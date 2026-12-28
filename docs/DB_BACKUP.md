# 数据库备份与恢复

## 方案概览

- **备份脚本**：`/usr/local/bin/tcg-mongo-backup`（源码见 `scripts/tcg-mongo-backup`）
- **定时任务**：ubuntu crontab 每日 `03:30` 自动执行
- **备份目录**：`/home/ubuntu/tcg-backups/db/`（权限 `700`，备份文件 `600`）
- **文件格式**：`tcg-YYYYmmdd-HHMMSS.archive.gz`（`mongodump --archive --gzip` 单文件）
- **保留策略**：最近 30 天自动清理，且始终至少保留 1 份最新备份
- **可靠性**：备份先写 `.part` 临时文件 → 检查体积 → `mongorestore --dryRun` 解析校验通过后才原子改名；校验失败不会覆盖/删除旧备份
- **保护机制**：`flock` 防并发重叠；可用磁盘 < 2048MB 时中止并记录日志；`nice 10` 降低对线上影响

## 日志与状态

```bash
tail -n 20 /var/log/tcg/backup.log      # 备份运行日志
ls -lh /home/ubuntu/tcg-backups/db/     # 查看已有备份
crontab -l | grep tcg-                   # 查看定时任务
```

正常日志示例：

```
[2026-12-28 21:18:52] OK: /home/ubuntu/tcg-backups/db/tcg-20261228-211851.archive.gz (7.2M)
```

## 手动执行一次备份

```bash
/usr/local/bin/tcg-mongo-backup
```

## 恢复步骤（谨慎操作）

> 恢复会覆盖现有数据，建议在低峰期操作；先停写或先停服务，恢复后再启动。

```bash
# 1. 选择要恢复的备份
ls -lt /home/ubuntu/tcg-backups/db/ | head

# 2. 可选：先备份当前状态
/usr/local/bin/tcg-mongo-backup

# 3. 恢复（--drop 会清空同名集合后重建）
URI=$(grep -E '^MONGODB_URI=' /var/www/TCG-Management-System/.env | tail -1 | cut -d= -f2- | tr -d '\r')
mongorestore --uri="$URI" \
  --archive=/home/ubuntu/tcg-backups/db/tcg-20261228-211851.archive.gz \
  --gzip --drop

# 4. 重启后端并检查健康
pm2 restart tcg-backend
curl -s http://127.0.0.1:8000/api/health
```

### 只恢复到临时库做验证（不影响线上）

```bash
mongorestore --uri="$URI" \
  --archive=/home/ubuntu/tcg-backups/db/tcg-YYYYmmdd-HHMMSS.archive.gz \
  --gzip --nsFrom='tcg_card_system.*' --nsTo='tcg_restore_test.*'
# 核对后删除临时库
mongosh --quiet --eval "db.getSiblingDB('tcg_restore_test').dropDatabase()"
```

## 常用调整

| 需求 | 修改位置 |
|---|---|
| 修改执行时间 | `crontab -e` 中的 `30 3 * * * /usr/local/bin/tcg-mongo-backup` |
| 修改保留天数 | 脚本内 `RETENTION_DAYS=30` |
| 修改低磁盘阈值 | 脚本内 `MIN_FREE_MB=2048` |
| 修改备份目录 | 脚本内 `BACKUP_DIR` |

## 已完成的验证记录（2026-12-28）

- 首次备份：`tcg-20261228-211851.archive.gz`（7.2 MB），`mongorestore --dryRun` 校验通过
- 恢复演练：恢复到临时库 `tcg_restore_test` → 52 个集合、`users` 5→5、`inventoryitems` 9476→9476，核对一致后删除临时库
- 清理验证：伪造 31 天前的过期文件，重新备份后被自动清理并记录 `CLEANED`，现有有效备份保留

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Deserialize;
use serde_json::Value;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SqlStatement {
    sql: String,
    #[serde(default)]
    params: Vec<Value>,
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&base).map_err(|e| e.to_string())?;
    Ok(base)
}

fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("staratlas.db"))
}

fn json_to_sql(value: &Value) -> rusqlite::types::Value {
    match value {
        Value::Null => rusqlite::types::Value::Null,
        Value::Bool(b) => rusqlite::types::Value::Integer(i64::from(*b)),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                rusqlite::types::Value::Integer(i)
            } else if let Some(f) = n.as_f64() {
                rusqlite::types::Value::Real(f)
            } else {
                rusqlite::types::Value::Text(n.to_string())
            }
        }
        Value::String(s) => rusqlite::types::Value::Text(s.clone()),
        other => rusqlite::types::Value::Text(other.to_string()),
    }
}

/// 桌面端本地 SQLite 事务：数据默认保存在客户端本机，不依赖账号或网络
#[tauri::command]
fn execute_transaction(app: AppHandle, statements: Vec<SqlStatement>) -> Result<(), String> {
    let mut conn = rusqlite::Connection::open(db_path(&app)?).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for stmt in statements {
        let mut prepared = tx
            .prepare(&stmt.sql)
            .map_err(|e| format!("SQL 预处理失败: {} ({})", e, stmt.sql))?;
        let params: Vec<rusqlite::types::Value> = stmt.params.iter().map(json_to_sql).collect();
        let refs: Vec<&dyn rusqlite::ToSql> = params.iter().map(|v| v as &dyn rusqlite::ToSql).collect();
        prepared
            .execute(refs.as_slice())
            .map_err(|e| format!("SQL 执行失败: {} ({})", e, stmt.sql))?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

/// 读取本地 SQLite 中保存的快照原文（用于登录后的手动同步选择）
#[tauri::command]
fn read_local_snapshot(app: AppHandle) -> Result<Option<String>, String> {
    let conn = rusqlite::Connection::open(db_path(&app)?).map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT value FROM starAtlas_kv WHERE key = 'snapshot'")
        .map_err(|e| e.to_string())?;
    let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
    match rows.next().map_err(|e| e.to_string())? {
        Some(row) => Ok(Some(row.get::<_, String>(0).map_err(|e| e.to_string())?)),
        None => Ok(None),
    }
}

/// 本地快照备份（写入客户端数据目录 backups/）
#[tauri::command]
fn backup_write(app: AppHandle, name: String, contents: String) -> Result<(), String> {
    let safe: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        .collect();
    if safe.is_empty() || safe == "." || safe == ".." || safe.contains("..") {
        return Err("非法备份文件名".into());
    }
    let dir = data_dir(&app)?.join("backups");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::fs::write(dir.join(safe), contents).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn open_data_directory(app: AppHandle) -> Result<(), String> {
    let dir = data_dir(&app)?;
    std::process::Command::new("explorer")
        .arg(&dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn open_local_path_cmd(path: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("路径为空".into());
    }
    std::process::Command::new("explorer")
        .arg(trimmed)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn show_main_window_cmd(app: AppHandle, route: Option<String>) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
        if let Some(route) = route {
            let _ = window.eval(format!("window.location.hash = {:?}", route));
        }
    }
    Ok(())
}

// 桌面专属能力的安全降级：网页端不会调用这些命令；保留注册以免桌面端出现未注册错误
#[tauri::command]
fn set_popover_draft(_dirty: bool) -> Result<(), String> { Ok(()) }
#[tauri::command]
fn set_tray_labels(_labels: Value) -> Result<(), String> { Ok(()) }
#[tauri::command]
fn set_tray_context(_context: Value) -> Result<(), String> { Ok(()) }
#[tauri::command]
fn set_capture_shortcut(_enabled: bool) -> Result<(), String> { Ok(()) }
#[tauri::command]
fn timer_watch_idle(_enabled: bool) -> Result<(), String> { Ok(()) }
#[tauri::command]
fn timer_confirm(_ids: Vec<String>) -> Result<(), String> { Ok(()) }
#[tauri::command]
fn reminders_set(_enabled: bool, _items: Value) -> Result<(), String> { Ok(()) }
#[tauri::command]
fn agent_respond(_id: String, _body: String) -> Result<(), String> { Ok(()) }
#[tauri::command]
fn cancel_delivery(_job: Value) -> Result<(), String> { Ok(()) }
#[tauri::command]
fn clear_package_locations(_session: Value) -> Result<(), String> { Ok(()) }
#[tauri::command]
fn capture_delivery() -> Result<Vec<Value>, String> { Ok(vec![]) }
#[tauri::command]
fn package_delivery() -> Result<Vec<Value>, String> { Ok(vec![]) }

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            execute_transaction,
            read_local_snapshot,
            backup_write,
            open_data_directory,
            open_local_path_cmd,
            show_main_window_cmd,
            set_popover_draft,
            set_tray_labels,
            set_tray_context,
            set_capture_shortcut,
            timer_watch_idle,
            timer_confirm,
            reminders_set,
            agent_respond,
            cancel_delivery,
            clear_package_locations,
            capture_delivery,
            package_delivery,
        ])
        .run(tauri::generate_context!())
        .expect("error while running 沉星 · StarAtlas desktop");
}

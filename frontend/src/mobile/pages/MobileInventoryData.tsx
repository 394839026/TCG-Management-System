import MobileDesktopGuide from './MobileDesktopGuide'

export default function MobileInventoryData() {
  return (
    <MobileDesktopGuide
      title={"库存数据管理"}
      description={"批量导入、导出与文件上传需要桌面端的大表格操作。手机端仅提供只读摘要，支持随时复制链接到电脑打开。"}
      desktopPath={"/inventory-data-management"}
    />
  )
}

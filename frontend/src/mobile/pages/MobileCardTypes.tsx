import MobileDesktopGuide from './MobileDesktopGuide'

export default function MobileCardTypes() {
  return (
    <MobileDesktopGuide
      title={"卡牌类型管理"}
      description={"卡牌类型导入与批量编辑请使用电脑端；手机端不提供文件上传。"}
      desktopPath={"/card-type-management"}
    />
  )
}

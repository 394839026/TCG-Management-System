import MobileDesktopGuide from './MobileDesktopGuide'

export default function MobileTaskManagement() {
  return (
    <MobileDesktopGuide
      title={"任务管理"}
      description={"任务创建、进度配置与开关控制请在电脑端操作；手机端可在「任务中心」查看并领取奖励。"}
      desktopPath={"/task-management"}
    />
  )
}

import MobileDesktopGuide from './MobileDesktopGuide'

export default function MobileMusicManagement() {
  return (
    <MobileDesktopGuide
      title={"音乐管理"}
      description={"音频上传与试听请在电脑端操作，手机端不提供上传入口。"}
      desktopPath={"/music-management"}
    />
  )
}

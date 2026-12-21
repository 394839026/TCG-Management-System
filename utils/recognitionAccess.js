// 图片识别功能的临时访问控制。
// 以图搜卡 / 拍照入库暂不开放给普通用户；卡组截图导入与群聊图片标注不受此开关影响。
// RECOGNITION_ADMIN_ONLY=false 可恢复为所有登录用户可用。

const isEnabled = (value) => ['true', '1', 'on', 'yes'].includes(String(value ?? '').toLowerCase())

const isAdminRole = (role) => role === 'admin' || role === 'superadmin'

const isRecognitionAdminOnly = () =>
  isEnabled(process.env.RECOGNITION_ADMIN_ONLY === undefined ? 'true' : process.env.RECOGNITION_ADMIN_ONLY)

const canUseInventoryRecognition = (role) => !isRecognitionAdminOnly() || isAdminRole(role)

module.exports = {
  isEnabled,
  isAdminRole,
  isRecognitionAdminOnly,
  canUseInventoryRecognition
}

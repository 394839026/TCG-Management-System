// 功能开关：把对应环境变量设为 false 即暂时禁用，数据与其他接口不受影响
// 本模块可能在 server.js 的 dotenv.config() 之前被 require，这里确保环境变量先加载
require('dotenv').config();

function envFlag(name, defaultValue = false) {
  const value = process.env[name];
  if (value === undefined || value === '') return defaultValue;
  return !['false', '0', 'off', 'no'].includes(String(value).toLowerCase());
}

const featureFlags = {
  gacha: envFlag('FEATURE_GACHA_ENABLED', true),
};

// 暂停中的功能统一提示
function requireFeature(name) {
  return (req, res, next) => {
    if (featureFlags[name]) return next();
    return res.status(403).json({
      success: false,
      code: 'FEATURE_DISABLED',
      message: `${name === 'gacha' ? '抽卡模拟器和概率管理' : name}功能已暂时禁用`,
    });
  };
}

module.exports = { featureFlags, requireFeature };

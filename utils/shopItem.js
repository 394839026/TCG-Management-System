/**
 * 店铺库存项统一读取工具：兼容卡牌模板商品（template）与自定义商品（customItem）
 */

const isCustomShopItem = (item) => Boolean(item?.customItem?.name)

const getShopItemName = (item) =>
  item?.customItem?.name || item?.template?.itemName || '未知物品'

const getShopItemImages = (item) => {
  if (item?.customItem?.imageUrl) return [item.customItem.imageUrl]
  return item?.template?.images || []
}

const getShopItemType = (item) =>
  item?.customItem?.name ? 'custom' : item?.template?.itemType

/** 自定义商品图片 URL 白名单：仅允许 http(s) 或站内相对路径，阻断 javascript:/data: 等危险协议 */
const isValidCustomImageUrl = (url) => {
  if (url === undefined || url === null || url === '') return true
  if (typeof url !== 'string' || url.length > 500) return false
  const trimmed = url.trim()
  if (!trimmed) return true
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

module.exports = {
  isCustomShopItem,
  getShopItemName,
  getShopItemImages,
  getShopItemType,
  isValidCustomImageUrl,
}

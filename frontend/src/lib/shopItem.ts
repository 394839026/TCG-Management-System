/** 店铺库存项展示工具：兼容卡牌模板商品（template）与自定义商品（customItem） */

export interface ShopCustomItem {
  name: string
  description?: string
  category?: string
  imageUrl?: string
  unit?: string
}

export interface ShopItemTemplate {
  itemName?: string
  rarity?: string
  itemType?: string
  images?: string[]
  runeCardInfo?: { version?: string; cardNumber?: string }
}

export interface ShopInventoryLike {
  template?: ShopItemTemplate | null
  customItem?: ShopCustomItem | null
}

export const isCustomShopItem = (item?: ShopInventoryLike | null) =>
  Boolean(item?.customItem?.name)

export const getShopItemName = (item?: ShopInventoryLike | null) =>
  item?.customItem?.name || item?.template?.itemName || '未知物品'

export const getShopItemImage = (item?: ShopInventoryLike | null) =>
  item?.customItem?.imageUrl || item?.template?.images?.[0] || ''

export const getShopItemCardNumber = (item?: ShopInventoryLike | null) =>
  item?.template?.runeCardInfo?.cardNumber || ''

export const getShopItemRarity = (item?: ShopInventoryLike | null) =>
  item?.template?.rarity || ''

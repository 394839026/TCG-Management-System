// 实时同步 hook —— 订阅后端 SSE 事件，在后台增删改数据后精准失效前端缓存。
// 使用 fetch 流式读取而非 EventSource，以便携带 Authorization header 通过鉴权。

import { useEffect, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/contexts/AuthContext'
import { registerRealtimeDisconnect } from '@/lib/realtimeControl'

/**
 * 全局 SSE 连接状态：由唯一的 useRealtimeSync 连接维护。
 * 页面通过 useRealtimeStatus() 订阅即可显示连接状态，无需再开第二条长连接。
 */
export type RealtimeStatus = 'offline' | 'connecting' | 'connected' | 'reconnecting'
let currentStatus: RealtimeStatus = 'offline'
const statusListeners = new Set<() => void>()

function publishStatus(next: RealtimeStatus) {
  if (currentStatus === next) return
  currentStatus = next
  statusListeners.forEach(listener => {
    try { listener() } catch { /* 单个订阅者异常不影响其他订阅者 */ }
  })
}

export function subscribeRealtimeStatus(listener: () => void): () => void {
  statusListeners.add(listener)
  return () => { statusListeners.delete(listener) }
}

export function getRealtimeStatus(): RealtimeStatus {
  return currentStatus
}

/** 订阅全局实时连接状态（不创建额外 SSE 连接） */
export function useRealtimeStatus(): RealtimeStatus {
  return useSyncExternalStore(subscribeRealtimeStatus, getRealtimeStatus, () => 'offline' as RealtimeStatus)
}

/**
 * 资源类型 → 需要失效的 queryKey 前缀映射。
 * 后台删除某类资源后，所有相关页面（前台展示 + 后台管理）的缓存都会被刷新。
 * 这里用「前缀」匹配：invalidateQueries({ queryKey }) 默认会失效所有以该数组开头的查询。
 */
const RESOURCE_QUERY_KEYS: Record<string, string[][]> = {
  announcement: [['announcements']],
  task: [['tasks'], ['adminTasks']],
  user: [['users'], ['searchUsers'], ['analyticsPlatformUsers'], ['analyticsPlatformOverview']],
  bounty: [['bounties'], ['adminBounties']],
  cardType: [['cardTypes'], ['cardPool'], ['deckDetailCardPool'], ['deckCoverSvePool'], ['deckCoverRunePool'], ['cardNameAutocomplete']],
  gachaProbability: [['gachaProbabilityConfigs'], ['gachaActiveConfig']],
  groupChat: [['myGroups'], ['allGroups'], ['group'], ['groupMessages']],
  inventoryTemplate: [['inventory'], ['inventory-templates'], ['inventoryTemplates'], ['inventoryStats'], ['deckUsage'], ['tradeUsage'], ['cardPool']],
  inventory: [['inventory'], ['inventory-templates'], ['inventoryTemplates'], ['inventoryStats'], ['deckUsage'], ['tradeUsage'], ['cardPool'], ['userInventory']],
  music: [['musicList'], ['adminMusicList']],
  platformStoreItem: [['platformStoreItems'], ['platformStoreAdminItems'], ['platformStoreRedemptions'], ['teamStoreRedemptions']],
  platformStoreInviteCode: [['adminInviteCodes'], ['backpack'], ['backpack-count']],
  deck: [['decks'], ['deck'], ['myDecks'], ['deckUsage']],
  feedback: [['feedbackMine'], ['feedbackAdminList']],
}

interface RealtimeEvent {
  type: 'delete' | 'sync' | 'message' | 'connected' | 'ping' | 'heartbeat'
  resource?: string
  id?: string
  conversationId?: string
  seq?: number
  sender?: string
  recipients?: string[]
  ts?: number
}

/** 去重集合上限，防止长时间在线时无限增长 */
const MAX_SEEN_MESSAGES = 500

/**
 * 消息事件 → 需要失效的 queryKey。
 * 私聊前端以「对方用户 ID」作为 messages 的 key，但 SSE 推的是会话 ObjectId，
 * 因此同时失效会话级 key 与会话列表，确保任意一种键都能刷新。
 */
function messageQueryKeys(conversationId: string): string[][] {
  return [
    ['messages', conversationId],
    ['groupMessages', conversationId],
    ['shopMessages', conversationId],
    ['conversations'],
    ['myGroups'],
  ]
}

export function useRealtimeSync() {
  const queryClient = useQueryClient()
  const { token, isAuthenticated } = useAuth()

  useEffect(() => {
    if (!isAuthenticated || !token) {
      publishStatus('offline')
      return
    }

    let stopped = false
    let abortController: AbortController | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let retryDelay = 2000 // 断线重连初始退避（ms），逐步翻倍至上限
    let connected = false // 是否正在读取事件流
    let connecting = false // 是否已有连接请求在进行中
    const seenMessages = new Set<string>()

    const clearReconnectTimer = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
    }

    const connect = async () => {
      if (stopped || connecting) return
      connecting = true
      publishStatus('connecting')
      abortController = new AbortController()

      try {
        const response = await fetch('/api/events', {
          headers: { Authorization: `Bearer ${token}` },
          signal: abortController.signal,
        })

        if (!response.ok || !response.body) throw new Error(`SSE 连接失败: ${response.status}`)

        // 连接成功，重置退避
        retryDelay = 2000
        connected = true
        publishStatus('connected')

        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''

        while (!stopped) {
          const { done, value } = await reader.read()
          if (done) break

          buffer += decoder.decode(value, { stream: true })

          // SSE 以空行分隔事件
          const frames = buffer.split('\n\n')
          buffer = frames.pop() ?? ''

          for (const frame of frames) {
            const lines = frame.split('\n')
            // 心跳帧（后端下发 ': ping'）以及纯注释帧不携带数据，直接忽略
            if (lines.some(line => line.startsWith(':'))) continue

            // 兼容多行 data 帧：按 SSE 规范以换行拼接
            const dataLines = lines.filter(line => line.startsWith('data:'))
            if (!dataLines.length) continue
            const payload = dataLines.map(line => line.slice(5).trimStart()).join('\n')

            let event: RealtimeEvent
            try {
              event = JSON.parse(payload)
            } catch {
              continue
            }
            if (!event || typeof event !== 'object') continue
            // connected / ping / heartbeat 仅用于保活与连通性确认，不触发缓存刷新
            if (
              event.type === 'connected' ||
              event.type === 'ping' ||
              event.type === 'heartbeat'
            ) continue

            if ((event.type === 'delete' || event.type === 'sync') && event.resource) {
              const keys = RESOURCE_QUERY_KEYS[event.resource]
              if (keys) {
                keys.forEach(key => queryClient.invalidateQueries({ queryKey: key }))
              }
            } else if (event.type === 'message' && event.conversationId) {
              // 同一 (conversationId, seq) 可能由多个连接重复推送，只失效一次。
              // seq 缺失时无法判定重复，保持原行为照常失效。
              if (typeof event.seq === 'number') {
                const dedupeKey = `${event.conversationId}#${event.seq}`
                if (seenMessages.has(dedupeKey)) continue
                seenMessages.add(dedupeKey)
                if (seenMessages.size > MAX_SEEN_MESSAGES) {
                  // Set 迭代顺序即插入顺序，淘汰最早的一半
                  let toDelete = Math.ceil(seenMessages.size / 2)
                  for (const key of seenMessages) {
                    if (toDelete-- <= 0) break
                    seenMessages.delete(key)
                  }
                }
              }

              // 新消息：精准失效该会话的消息与会话列表，替代前端轮询
              messageQueryKeys(event.conversationId).forEach(key =>
                queryClient.invalidateQueries({ queryKey: key })
              )
              // 私聊：前端 messages 的 key 是「对方用户 ID」，需要额外失效
              ;(event.recipients || []).forEach(userId =>
                queryClient.invalidateQueries({ queryKey: ['messages', userId] })
              )
            }
          }
        }
      } catch (err: any) {
        if (stopped || err?.name === 'AbortError') return
        // 连接异常，交给下方重连逻辑
      } finally {
        connected = false
        connecting = false
        if (!stopped) publishStatus('reconnecting')
      }

      if (!stopped) {
        clearReconnectTimer()
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null
          void connect()
        }, retryDelay)
        retryDelay = Math.min(retryDelay * 2, 30000)
      }
    }

    // 页面重新可见时，若连接已断开则取消退避等待、立即重连一次
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible' || stopped || connected) return
      clearReconnectTimer()
      retryDelay = 2000
      void connect()
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    registerRealtimeDisconnect(() => {
      stopped = true
      clearReconnectTimer()
      abortController?.abort()
      publishStatus('offline')
    })

    void connect()

    return () => {
      stopped = true
      publishStatus('offline')
      registerRealtimeDisconnect(null)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      clearReconnectTimer()
      abortController?.abort()
    }
  }, [token, isAuthenticated, queryClient])
}

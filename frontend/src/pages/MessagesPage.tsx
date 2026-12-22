import { useState, useEffect, useRef, type ChangeEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  MessageCircle,
  Check,
  X,
  Users,
  Bell,
  ArrowLeft,
  User,
  Trash2,
  CheckCircle,
  Gift,
  UsersRound,
  UserPlus,
  Search,
  Eye,
  AlertCircle,
  Image as ImageIcon,
  ScanLine,
  Briefcase,
  Clock,
  RefreshCw
} from 'lucide-react'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import { Input } from '@/components/ui/input'
import { EmojiPicker } from '@/components/EmojiPicker'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { 
  friendService, 
  messageService, 
  notificationService,
  groupChatService,
  Conversation, 
  TradeMessage,
  Notification,
  GroupChat,
  GroupMessage
} from '@/services/api'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { useRealtimeStatus } from '@/hooks/useRealtimeSync'
import { compressImageToLimit, formatBytes, MAX_IMAGE_BYTES } from '@/lib/imageCompress'

type ActiveTab = 'friend-messages' | 'group-chats' | 'system-notifications' | 'friend-requests'

const LOADING_TEXT = '加载中...'
const ERROR_TEXT = '加载失败，请稍后重试'

/** 搜索输入防抖，避免每敲一个字符都触发查询 */
function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}

/**
 * 消息列表滚动行为：用户贴近底部时自动跟随；向上翻历史时保持位置并提示新消息。
 * key 变化（切换会话）时重置并滚到底部。
 */
function useMessageAutoScroll(count: number, key?: string) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [hasNewMessage, setHasNewMessage] = useState(false)
  const prevRef = useRef<{ key?: string; count: number }>({ key: undefined, count: 0 })

  const isNearBottom = () => {
    const el = containerRef.current
    if (!el) return true
    return el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  useEffect(() => {
    const prev = prevRef.current
    const keyChanged = prev.key !== key
    const grew = !keyChanged && count > prev.count
    prevRef.current = { key, count }

    if (keyChanged || !containerRef.current) {
      setHasNewMessage(false)
      if (containerRef.current) {
        containerRef.current.scrollTop = containerRef.current.scrollHeight
      }
      return
    }
    if (count === prev.count) return
    if (isNearBottom()) {
      setHasNewMessage(false)
      containerRef.current.scrollTop = containerRef.current.scrollHeight
    } else if (grew) {
      setHasNewMessage(true)
    }
  }, [count, key])

  const onScroll = () => {
    if (isNearBottom()) setHasNewMessage(false)
  }

  const jumpToBottom = () => {
    const el = containerRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    setHasNewMessage(false)
  }

  return { containerRef, hasNewMessage, onScroll, jumpToBottom }
}

export function MessagesPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('friend-messages')
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null)
  const [selectedGroupChat, setSelectedGroupChat] = useState<GroupChat | null>(null)
  const [messageInput, setMessageInput] = useState('')
  const [groupMessageInput, setGroupMessageInput] = useState('')
  const [uploadingGroupImage, setUploadingGroupImage] = useState(false)
  const groupImageInputRef = useRef<HTMLInputElement>(null)
  const [showInviteDialog, setShowInviteDialog] = useState(false)
  const [userSearchQuery, setUserSearchQuery] = useState('')
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([])
  const [conversationSearch, setConversationSearch] = useState('')
  const realtimeStatus = useRealtimeStatus()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const friendId = searchParams.get('friendId')

  const { data: conversationsData, isLoading: conversationsLoading, isError: conversationsError } = useQuery({
    queryKey: ['conversations'],
    queryFn: () => messageService.getConversations(),
  })

  const { data: friendsData } = useQuery({
    queryKey: ['friends'],
    queryFn: () => friendService.getFriends(),
    enabled: !!friendId, // 只有在有friendId时才加载
  })

  const { data: messagesData, isLoading: messagesLoading, isError: messagesError } = useQuery({
    queryKey: ['messages', selectedConversation?._id],
    queryFn: () => selectedConversation ? messageService.getMessages(selectedConversation._id) : null,
    enabled: !!selectedConversation,
  })

  const { data: groupChatsData, isLoading: groupChatsLoading, isError: groupChatsError } = useQuery({
    queryKey: ['myGroups'],
    queryFn: () => groupChatService.getMyGroups(),
  })

  const { data: groupMessagesData, isLoading: groupMessagesLoading, isError: groupMessagesError } = useQuery({
    queryKey: ['groupMessages', selectedGroupChat?._id],
    queryFn: () => selectedGroupChat ? groupChatService.getMessages(selectedGroupChat._id) : null,
    enabled: !!selectedGroupChat,
    staleTime: 2000,
  })

  const { data: friendRequestsData, isLoading: friendRequestsLoading, isError: friendRequestsError } = useQuery({
    queryKey: ['friendRequests'],
    queryFn: () => friendService.getRequests(),
  })

  const { data: notificationsData, isLoading: notificationsLoading, isError: notificationsError } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => notificationService.getNotifications(),
  })

  const { data: unreadNotificationsData } = useQuery({
    queryKey: ['unreadNotificationsCount'],
    queryFn: () => notificationService.getUnreadCount(),
  })

  // 消息刷新改由 SSE 推送驱动（useRealtimeSync 收到 message 事件后精准失效）。
  // 这里仅保留「窗口重新聚焦」时的兜底刷新，应对 SSE 短暂断线重连窗口。
  useEffect(() => {
    const onFocus = () => {
      queryClient.invalidateQueries({ queryKey: ['conversations'] })
      queryClient.invalidateQueries({ queryKey: ['messages'] })
      queryClient.invalidateQueries({ queryKey: ['groupMessages'] })
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [queryClient])

  // SSE 连接状态来自全局唯一的 useRealtimeSync 连接，避免每个消息页再开一条长连接。
  const conversations = conversationsData?.data || []
  const friends = friendsData?.data || []
  const messages = messagesData?.data || []
  const groupChats = groupChatsData?.data || []
  const groupMessages = groupMessagesData?.data || []
  const friendRequests = friendRequestsData?.data || []
  const notifications = notificationsData?.data || []
  const unreadNotificationsCount = unreadNotificationsData?.count || 0

  const debouncedConversationSearch = useDebouncedValue(conversationSearch, 300)
  const debouncedUserSearchQuery = useDebouncedValue(userSearchQuery, 300)
  const privateScroll = useMessageAutoScroll(messages.length, selectedConversation?._id)
  const groupScroll = useMessageAutoScroll(groupMessages.length, selectedGroupChat?._id)

  const normalizedConversationSearch = debouncedConversationSearch.trim().toLowerCase()
  const filteredConversations = normalizedConversationSearch
    ? conversations.filter((c: Conversation) => {
        const other = c.participants?.find((p: any) => p._id !== user?._id) || c.participants?.[0]
        return [other?.username, c.lastMessage?.content]
          .some(value => String(value || '').toLowerCase().includes(normalizedConversationSearch))
      })
    : conversations

  const realtimeStatusText = realtimeStatus === 'connected'
    ? '已连接'
    : realtimeStatus === 'connecting' ? '连接中'
    : realtimeStatus === 'offline' ? '未连接' : '重连中'

  useEffect(() => {
    if (friendId) {
      const conversation = conversations.find((c: Conversation) => {
        const other = c.participants.find((p: any) => p._id !== user?._id)
        return other?._id === friendId
      })
      
      if (conversation) {
        setSelectedConversation(conversation)
        messageService.markAsRead(conversation._id)
        queryClient.invalidateQueries({ queryKey: ['conversations'] })
      } else if (friends.length > 0 && user && user._id) {
        // 如果没有找到对话，但有friends数据，查找对应的好友信息
        const friend = friends.find((f: any) => {
          const friendUserId = f.friend?._id || f.friendId
          return friendUserId === friendId
        })
        
        if (friend) {
          const friendUser = friend.friend || { _id: friendId, username: '好友' }
          // 创建一个临时的conversation对象，用于显示聊天界面
          const tempConversation: Conversation = {
            _id: friendId, // 用好友ID作为临时conversationId
            participants: [
              { _id: user._id, username: user.username, avatar: user.avatar },
              { _id: friendUser._id, username: friendUser.username, avatar: friendUser.avatar }
            ],
            listingId: undefined,
            lastMessage: undefined,
            unreadCount: 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          }
          setSelectedConversation(tempConversation)
        } else if (user && user._id) {
          // 如果找不到好友信息，使用默认信息
          const tempConversation: Conversation = {
            _id: friendId, // 用好友ID作为临时conversationId
            participants: [
              { _id: user._id, username: user.username, avatar: user.avatar },
              { _id: friendId, username: '好友', avatar: '' }
            ],
            listingId: undefined,
            lastMessage: undefined,
            unreadCount: 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          }
          setSelectedConversation(tempConversation)
        }
      } else if (user && user._id) {
        // 如果没有找到对话且friends还未加载完成，创建临时的conversation
        const tempConversation: Conversation = {
          _id: friendId, // 用好友ID作为临时conversationId
          participants: [
            { _id: user._id, username: user.username, avatar: user.avatar },
            { _id: friendId, username: '好友', avatar: '' }
          ],
          listingId: undefined,
          lastMessage: undefined,
          unreadCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
        setSelectedConversation(tempConversation)
      }
    }

    const groupChatId = searchParams.get('groupChatId')
    if (groupChatId) {
      // 确保活动标签是群聊标签
      setActiveTab('group-chats')
      // 如果还没有选中群聊，尝试查找并选中
      if (!selectedGroupChat && groupChats.length > 0) {
        const groupChat = groupChats.find((g: GroupChat) => g._id === groupChatId)
        if (groupChat) {
          setSelectedGroupChat(groupChat)
        }
      }
    }
  }, [friendId, conversations, friends, user?._id, searchParams, groupChats, selectedGroupChat])

  // 额外的 useEffect 来处理群聊数据加载完成后的选择
  useEffect(() => {
    const groupChatId = searchParams.get('groupChatId')
    if (groupChatId && !selectedGroupChat && groupChats.length > 0) {
      const groupChat = groupChats.find((g: GroupChat) => g._id === groupChatId)
      if (groupChat) {
        setSelectedGroupChat(groupChat)
      }
    }
  }, [groupChats, searchParams, selectedGroupChat])

  // 支持从顶部通知铃铛通过 ?tab= 直达指定标签页（system-notifications / friend-requests 等）
  useEffect(() => {
    const tab = searchParams.get('tab') as ActiveTab | null
    if (tab && ['friend-messages', 'group-chats', 'system-notifications', 'friend-requests'].includes(tab)) {
      setActiveTab(tab)
    }
  }, [searchParams])

  const sendMessageMutation = useMutation({
    mutationFn: ({ conversationId, content }: { conversationId: string; content: string }) => 
      messageService.sendMessage(conversationId, content),
    onSuccess: (_data, variables) => {
      // 仅当输入框仍是本次发送的内容时清空，避免覆盖发送期间的新草稿
      setMessageInput(prev => (prev === variables.content ? '' : prev))
      queryClient.invalidateQueries({ queryKey: ['messages', selectedConversation?._id] })
      queryClient.invalidateQueries({ queryKey: ['conversations'] })
      toast.success('消息已发送')
      // 发送成功后，刷新对话列表，确保新对话显示
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['conversations'] })
      }, 500)
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '消息发送失败，草稿已保留')
    },
  })

  const sendGroupMessageMutation = useMutation({
    mutationFn: ({ groupId, content }: { groupId: string; content: string }) => 
      groupChatService.sendMessage(groupId, content),
    onSuccess: (_data, variables) => {
      setGroupMessageInput(prev => (prev === variables.content ? '' : prev))
      queryClient.invalidateQueries({ queryKey: ['groupMessages', selectedGroupChat?._id] })
      queryClient.invalidateQueries({ queryKey: ['myGroups'] })
      toast.success('消息已发送')
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['myGroups'] })
      }, 500)
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '消息发送失败，草稿已保留')
    },
  })

  const sendGroupImageMutation = useMutation({
    mutationFn: ({ groupId, file }: { groupId: string; file: File }) =>
      groupChatService.sendImage(groupId, file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['groupMessages', selectedGroupChat?._id] })
      queryClient.invalidateQueries({ queryKey: ['myGroups'] })
      toast.success('图片已发送')
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['myGroups'] })
      }, 500)
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '图片发送失败')
    },
    onSettled: () => setUploadingGroupImage(false),
  })

  const acceptRequestMutation = useMutation({
    mutationFn: (requestId: string) => friendService.acceptRequest(requestId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['friendRequests'] })
      queryClient.invalidateQueries({ queryKey: ['friends'] })
      toast.success('已接受好友请求')
    },
  })

  const rejectRequestMutation = useMutation({
    mutationFn: (requestId: string) => friendService.rejectRequest(requestId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['friendRequests'] })
      toast.success('已拒绝好友请求')
    },
  })

  const markNotificationAsReadMutation = useMutation({
    mutationFn: (notificationId: string) => notificationService.markAsRead(notificationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['unreadNotificationsCount'] })
    },
  })

  const markAllNotificationsAsReadMutation = useMutation({
    mutationFn: () => notificationService.markAllAsRead(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['unreadNotificationsCount'] })
      toast.success('已全部标记为已读')
    },
  })

  const markAllFriendMessagesAsReadMutation = useMutation({
    mutationFn: () => messageService.markAllAsRead(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['conversations'] })
      toast.success('所有好友消息已标记为已读')
    },
  })

  const markAllGroupChatsAsReadMutation = useMutation({
    mutationFn: () => groupChatService.markAllAsRead(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myGroups'] })
      toast.success('所有群聊消息已标记为已读')
    },
  })

  // 搜索用户（300ms 防抖后才发请求）
  const { data: searchUsersData } = useQuery({
    queryKey: ['searchUsers', debouncedUserSearchQuery],
    queryFn: () => friendService.searchUsers(debouncedUserSearchQuery),
    enabled: debouncedUserSearchQuery.trim().length >= 2,
  })

  // 添加成员到群聊
  const addGroupMembersMutation = useMutation({
    mutationFn: (userIds: string[]) => 
      groupChatService.addMembers(selectedGroupChat!._id, userIds),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myGroups'] })
      queryClient.invalidateQueries({ queryKey: ['group', selectedGroupChat!._id] })
      toast.success('邀请成功')
      setShowInviteDialog(false)
      setSelectedUserIds([])
      setUserSearchQuery('')
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '邀请失败')
    },
  })

  const deleteNotificationMutation = useMutation({
    mutationFn: (notificationId: string) => notificationService.deleteNotification(notificationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      toast.success('已删除通知')
    },
  })

  const getOtherParticipant = (conversation: Conversation) => {
    return conversation.participants.find(p => p._id !== user?._id) || conversation.participants[0]
  }

  const formatTime = (dateString: string) => {
    const date = new Date(dateString)
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }

  const formatDate = (dateString: string) => {
    const date = new Date(dateString)
    const now = new Date()
    const diff = now.getTime() - date.getTime()
    const hours = Math.floor(diff / (1000 * 60 * 60))
    if (hours < 1) return '刚刚'
    if (hours < 24) return `${hours}小时前`
    return date.toLocaleDateString('zh-CN')
  }

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'welcome':
        return <Gift className="w-6 h-6 text-green-500" />
      case 'friend_request':
        return <Users className="w-6 h-6 text-blue-500" />
      case 'friend_accepted':
        return <CheckCircle className="w-6 h-6 text-green-500" />
      case 'trade':
        return <MessageCircle className="w-6 h-6 text-purple-500" />
      case 'inventory_view_request':
        return <Eye className="w-6 h-6 text-yellow-500" />
      case 'inventory_view_accepted':
        return <CheckCircle className="w-6 h-6 text-green-500" />
      case 'inventory_view_rejected':
        return <AlertCircle className="w-6 h-6 text-red-500" />
      case 'shop_sign_request':
        return <Briefcase className="w-6 h-6 text-orange-500" />
      case 'shop_sign_accepted':
        return <CheckCircle className="w-6 h-6 text-green-500" />
      case 'shop_sign_rejected':
        return <AlertCircle className="w-6 h-6 text-red-500" />
      case 'shop_sign_terminate_request':
        return <Clock className="w-6 h-6 text-rose-500" />
      case 'shop_sign_terminate_cancelled':
        return <CheckCircle className="w-6 h-6 text-green-500" />
      case 'shop_sign_terminate_effective':
        return <AlertCircle className="w-6 h-6 text-red-500" />
      case 'shop_sign_renew_request':
        return <RefreshCw className="w-6 h-6 text-blue-500" />
      case 'shop_sign_renew_accepted':
        return <CheckCircle className="w-6 h-6 text-green-500" />
      case 'shop_sign_renew_rejected':
        return <AlertCircle className="w-6 h-6 text-red-500" />
      case 'task_reward':
        return <Gift className="w-6 h-6 text-yellow-500" />
      default:
        return <Bell className="w-6 h-6 text-gray-500" />
    }
  }

  const handleSendMessage = () => {
    if (!messageInput.trim() || !selectedConversation || sendMessageMutation.isPending) return
    sendMessageMutation.mutate({ 
      conversationId: selectedConversation._id, 
      content: messageInput 
    })
  }

  const handleSendGroupMessage = () => {
    if (!groupMessageInput.trim() || !selectedGroupChat || sendGroupMessageMutation.isPending) return
    sendGroupMessageMutation.mutate({ 
      groupId: selectedGroupChat._id, 
      content: groupMessageInput 
    })
  }

  const handleGroupImageChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !selectedGroupChat) return

    let finalFile: File = file
    if (file.size > MAX_IMAGE_BYTES) {
      // GIF 动图压缩会丢失动画，按约定保留原样并提示，不做自动压缩
      if (file.type === 'image/gif') {
        toast.error('GIF 动图超过 5MB，为保留动画无法自动压缩，请换一张小于 5MB 的动图')
        return
      }
      setUploadingGroupImage(true)
      try {
        // 目标压到 5MB 以下再留一点余量，避免恰好卡在后端 multer 的 5MB 硬限制上
        const result = await compressImageToLimit(file, MAX_IMAGE_BYTES - 200 * 1024)
        finalFile = result.file
        toast.success(`图片已自动压缩：${formatBytes(result.originalSize)} → ${formatBytes(result.compressedSize)}`)
      } catch (err) {
        setUploadingGroupImage(false)
        toast.error(err instanceof Error ? err.message : '图片压缩失败，请重试')
        return
      }
    }

    setUploadingGroupImage(true)
    sendGroupImageMutation.mutate({ groupId: selectedGroupChat._id, file: finalFile })
  }

  const handleSelectConversation = (conversation: Conversation) => {
    setSelectedConversation(conversation)
    messageService.markAsRead(conversation._id)
    queryClient.invalidateQueries({ queryKey: ['conversations'] })
  }

  const handleSelectGroupChat = (groupChat: GroupChat) => {
    setSelectedGroupChat(groupChat)
    // 标记群聊消息为已读
    groupChatService.markAsRead(groupChat._id).catch(() => {})
    queryClient.invalidateQueries({ queryKey: ['myGroups'] })
  }

  const handleBack = () => {
    setSelectedConversation(null)
    setSelectedGroupChat(null)
    navigate('/messages', { replace: true })
  }

  return (
    <div className="h-[calc(100vh-8rem)]">
      <div className="mb-6">
        <div className="flex items-center gap-3">
          <h1 className="text-3xl font-bold">消息中心</h1>
          <Badge variant="outline" className="text-xs">SSE {realtimeStatusText}</Badge>
        </div>
        <p className="text-muted-foreground mt-1">管理您的所有消息</p>
      </div>

      {!selectedConversation && !selectedGroupChat ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1 sm:gap-2 border-b">
            <Button
              variant={activeTab === 'friend-messages' ? 'default' : 'ghost'}
              onClick={() => setActiveTab('friend-messages')}
              className="rounded-b-none whitespace-nowrap shrink-0 px-2.5 sm:px-4"
            >
              <MessageCircle className="w-4 h-4 mr-2" />
              好友消息
              {conversations.reduce((sum: number, c: Conversation) => sum + c.unreadCount, 0) > 0 && (
                <Badge variant="destructive" className="ml-2">
                  {conversations.reduce((sum: number, c: Conversation) => sum + c.unreadCount, 0)}
                </Badge>
              )}
            </Button>
            <Button
              variant={activeTab === 'group-chats' ? 'default' : 'ghost'}
              onClick={() => setActiveTab('group-chats')}
              className="rounded-b-none whitespace-nowrap shrink-0 px-2.5 sm:px-4"
            >
              <UsersRound className="w-4 h-4 mr-2" />
              群聊
              {groupChats.reduce((sum: number, g: GroupChat) => sum + (g.unreadCount || 0), 0) > 0 && (
                <Badge variant="destructive" className="ml-2">
                  {groupChats.reduce((sum: number, g: GroupChat) => sum + (g.unreadCount || 0), 0)}
                </Badge>
              )}
            </Button>
            <Button
              variant={activeTab === 'system-notifications' ? 'default' : 'ghost'}
              onClick={() => setActiveTab('system-notifications')}
              className="rounded-b-none whitespace-nowrap shrink-0 px-2.5 sm:px-4"
            >
              <Bell className="w-4 h-4 mr-2" />
              系统通知
              {unreadNotificationsCount > 0 && (
                <Badge variant="destructive" className="ml-2">
                  {unreadNotificationsCount}
                </Badge>
              )}
            </Button>
            <Button
              variant={activeTab === 'friend-requests' ? 'default' : 'ghost'}
              onClick={() => setActiveTab('friend-requests')}
              className="rounded-b-none whitespace-nowrap shrink-0 px-2.5 sm:px-4"
            >
              <Users className="w-4 h-4 mr-2" />
              好友请求
              {friendRequests.length > 0 && (
                <Badge variant="destructive" className="ml-2">
                  {friendRequests.length}
                </Badge>
              )}
            </Button>
          </div>

          <div className="space-y-4">
            {activeTab === 'friend-messages' && (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    placeholder="搜索会话..."
                    className="pl-10"
                    value={conversationSearch}
                    onChange={(e) => setConversationSearch(e.target.value)}
                  />
                </div>
                {conversations.reduce((sum: number, c: Conversation) => sum + c.unreadCount, 0) > 0 && (
                  <div className="flex justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => markAllFriendMessagesAsReadMutation.mutate()}
                      disabled={markAllFriendMessagesAsReadMutation.isPending}
                    >
                      <CheckCircle className="w-4 h-4 mr-2" />
                      全部标记为已读
                    </Button>
                  </div>
                )}
                {conversationsError ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <AlertCircle className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
                      <p className="text-muted-foreground">{ERROR_TEXT}</p>
                    </CardContent>
                  </Card>
                ) : conversationsLoading ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto" />
                      <p className="text-muted-foreground mt-2">{LOADING_TEXT}</p>
                    </CardContent>
                  </Card>
                ) : filteredConversations.length === 0 ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <MessageCircle className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
                      <p className="text-muted-foreground">
                        {normalizedConversationSearch ? '未找到匹配的会话' : '暂无好友消息'}
                      </p>
                    </CardContent>
                  </Card>
                ) : (
                  filteredConversations.map((conversation: Conversation) => {
                    const other = getOtherParticipant(conversation)
                    return (
                      <Card
                        key={conversation._id}
                        className="cursor-pointer transition-all hover:bg-muted/50"
                        onClick={() => handleSelectConversation(conversation)}
                      >
                        <CardContent className="p-4">
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                              {other.avatar ? (
                                <img src={other.avatar} alt={other.username} className="w-full h-full rounded-full object-cover" loading="lazy" decoding="async" />
                              ) : (
                                <User className="w-6 h-6 text-primary" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between">
                                <h3 className="font-medium truncate">{other.username}</h3>
                                <span className="text-xs text-muted-foreground">
                                  {formatDate(conversation.updatedAt)}
                                </span>
                              </div>
                              <p className="text-sm text-muted-foreground truncate mt-1">
                                {conversation.lastMessage?.content || '开始对话'}
                              </p>
                            </div>
                            {conversation.unreadCount > 0 && (
                              <Badge variant="destructive" className="flex-shrink-0">
                                {conversation.unreadCount}
                              </Badge>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    )
                  })
                )}
              </>
            )}

            {activeTab === 'group-chats' && (
              <>
                <div className="flex justify-end">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => markAllGroupChatsAsReadMutation.mutate()}
                    disabled={markAllGroupChatsAsReadMutation.isPending}
                  >
                    <CheckCircle className="w-4 h-4 mr-2" />
                    全部标记为已读
                  </Button>
                </div>
                {groupChatsError ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <AlertCircle className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
                      <p className="text-muted-foreground">{ERROR_TEXT}</p>
                    </CardContent>
                  </Card>
                ) : groupChatsLoading ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto" />
                      <p className="text-muted-foreground mt-2">{LOADING_TEXT}</p>
                    </CardContent>
                  </Card>
                ) : groupChats.length === 0 ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <UsersRound className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
                      <p className="text-muted-foreground">暂无群聊</p>
                    </CardContent>
                  </Card>
                ) : (
                  groupChats.map((groupChat: GroupChat) => (
                    <Card
                      key={groupChat._id}
                      className="cursor-pointer transition-all hover:bg-muted/50"
                      onClick={() => handleSelectGroupChat(groupChat)}
                    >
                      <CardContent className="p-4">
                        <div className="flex items-center gap-4">
                          <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center flex-shrink-0 text-white font-bold text-lg">
                            {groupChat.name[0]}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between">
                              <h3 className="font-medium truncate">{groupChat.name}</h3>
                              <span className="text-xs text-muted-foreground">
                                {formatDate(groupChat.updatedAt)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-sm text-muted-foreground">{groupChat.members.length} 名成员</span>
                              <span className="text-sm text-muted-foreground">|</span>
                              <span className="text-sm text-muted-foreground truncate">
                                {groupChat.lastMessage?.content || '暂无消息'}
                              </span>
                            </div>
                          </div>
                          {groupChat.unreadCount && groupChat.unreadCount > 0 && (
                            <Badge variant="destructive" className="flex-shrink-0">
                              {groupChat.unreadCount}
                            </Badge>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  ))
                )}
              </>
            )}

            {activeTab === 'system-notifications' && (
              <>
                {notifications.length > 0 && (
                  <div className="flex justify-end mb-4">
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => markAllNotificationsAsReadMutation.mutate()}
                      disabled={markAllNotificationsAsReadMutation.isPending}
                    >
                      <CheckCircle className="w-4 h-4 mr-2" />
                      全部标记为已读
                    </Button>
                  </div>
                )}
                {notificationsError ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <AlertCircle className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
                      <p className="text-muted-foreground">{ERROR_TEXT}</p>
                    </CardContent>
                  </Card>
                ) : notificationsLoading ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto" />
                      <p className="text-muted-foreground mt-2">{LOADING_TEXT}</p>
                    </CardContent>
                  </Card>
                ) : notifications.length === 0 ? (
                  <Card>
                    <CardContent className="py-12 text-center">
                      <Bell className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
                      <p className="text-muted-foreground">暂无系统通知</p>
                    </CardContent>
                  </Card>
                ) : (
                  notifications.map((notification: Notification) => (
                    <Card
                      key={notification._id}
                      className={`transition-all hover:bg-muted/50 ${!notification.isRead ? 'bg-primary/5 border-primary/20' : ''}`}
                      onClick={() => {
                    if (!notification.isRead) {
                      markNotificationAsReadMutation.mutate(notification._id)
                    }
                    // 战队邀请通知跳转到邀请管理页面
                    if (notification.type === 'team_invite' || notification.title === '战队邀请') {
                      navigate('/team-invites')
                    }
                    // 订单相关通知跳转到订单详情
                    if (notification.type === 'order_created' || notification.type === 'order_cancelled' || notification.type === 'order_confirmed' || notification.type === 'order_completed') {
                      const orderId = (notification.data as any)?.orderId
                      if (orderId) {
                        navigate(`/orders?orderId=${orderId}`)
                      }
                    }
                    // 库存查看申请相关通知跳转到库存页面并打开申请管理
                    if (notification.type === 'inventory_view_request' || notification.type === 'inventory_view_accepted' || notification.type === 'inventory_view_rejected') {
                      navigate('/inventory?showViewRequests=true')
                    }
                    // 店铺签约申请：战队负责人跳转到战队签约管理审批；店铺侧跳转到店铺签约管理
                    if (notification.type === 'shop_sign_request' || notification.type === 'shop_sign_accepted' || notification.type === 'shop_sign_rejected') {
                      const teamId = (notification.data as any)?.teamId
                      const shopId = (notification.data as any)?.shopId
                      if (notification.type === 'shop_sign_request' && teamId) {
                        navigate(`/teams/${teamId}?tab=signing`)
                      } else if (shopId) {
                        navigate(`/shops/${shopId}?tab=signing`)
                      }
                    }
                    // 续签申请：战队负责人跳转到战队签约管理审批
                    if (notification.type === 'shop_sign_renew_request') {
                      const teamId = (notification.data as any)?.teamId
                      if (teamId) navigate(`/teams/${teamId}?tab=signing`)
                    }
                    // 解除/续签的店铺侧通知：跳转到店铺签约管理
                    if (['shop_sign_terminate_request', 'shop_sign_terminate_cancelled', 'shop_sign_terminate_effective',
                         'shop_sign_renew_accepted', 'shop_sign_renew_rejected'].includes(notification.type)) {
                      const shopId = (notification.data as any)?.shopId
                      if (shopId) navigate(`/shops/${shopId}?tab=signing`)
                    }
                    // 任务完成通知跳转到任务中心并定位到对应任务，方便领取奖励
                    if (notification.type === 'task_reward') {
                      const taskId = (notification.data as any)?.taskId
                      navigate(taskId ? `/tasks?taskId=${taskId}` : '/tasks')
                    }
                  }}
                    >
                      <CardContent className="p-4">
                        <div className="flex items-start gap-4">
                          <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                            {getNotificationIcon(notification.type)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between">
                              <div>
                                <h3 className="font-medium flex items-center gap-2">
                                  {notification.title}
                                  {!notification.isRead && (
                                    <span className="w-2 h-2 rounded-full bg-blue-500" />
                                  )}
                                </h3>
                                <p className="text-sm text-muted-foreground mt-1">
                                  {notification.content}
                                </p>
                                <p className="text-xs text-muted-foreground mt-2">
                                  {formatDate(notification.createdAt)}
                                </p>
                              </div>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  deleteNotificationMutation.mutate(notification._id)
                                }}
                                disabled={deleteNotificationMutation.isPending}
                                className="text-red-500 hover:text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))
                )}
              </>
            )}

            {activeTab === 'friend-requests' && (
              friendRequestsError ? (
                <Card>
                  <CardContent className="py-12 text-center">
                    <AlertCircle className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
                    <p className="text-muted-foreground">{ERROR_TEXT}</p>
                  </CardContent>
                </Card>
              ) : friendRequestsLoading ? (
                <Card>
                  <CardContent className="py-12 text-center">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto" />
                    <p className="text-muted-foreground mt-2">{LOADING_TEXT}</p>
                  </CardContent>
                </Card>
              ) : friendRequests.length === 0 ? (
                <Card>
                  <CardContent className="py-12 text-center">
                    <Users className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
                    <p className="text-muted-foreground">暂无好友请求</p>
                    <Button 
                      variant="outline" 
                      className="mt-4"
                      onClick={() => navigate('/friends')}
                    >
                      前往好友管理页
                    </Button>
                  </CardContent>
                </Card>
              ) : (
                friendRequests.map((request: any) => (
                  <Card key={request._id} className="cursor-pointer transition-all hover:bg-muted/50">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                          <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                            {request.from?.avatar ? (
                              <img src={request.from.avatar} alt={request.from.username} className="w-full h-full rounded-full object-cover" loading="lazy" decoding="async" />
                            ) : (
                              <User className="w-6 h-6 text-primary" />
                            )}
                          </div>
                          <div>
                            <h3 className="font-medium">{request.from?.username || '未知用户'}</h3>
                            <p className="text-sm text-muted-foreground">请求添加你为好友</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              acceptRequestMutation.mutate(request._id)
                            }}
                            disabled={acceptRequestMutation.isPending}
                          >
                            <Check className="w-4 h-4 mr-1" />
                            接受
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              rejectRequestMutation.mutate(request._id)
                            }}
                            disabled={rejectRequestMutation.isPending}
                          >
                            <X className="w-4 h-4 mr-1" />
                            拒绝
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )
            )}
          </div>
        </div>
      ) : (
        <div className="h-full flex flex-col">
          {selectedConversation ? (
            <>
              <div className="flex items-center gap-4 mb-4">
                <Button variant="ghost" size="icon" onClick={handleBack}>
                  <ArrowLeft className="w-5 h-5" />
                </Button>
                <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                  {(() => {
                    const other = getOtherParticipant(selectedConversation)
                    return other.avatar ? (
                      <img src={other.avatar} alt={other.username} className="w-full h-full rounded-full object-cover" loading="lazy" decoding="async" />
                    ) : (
                      <User className="w-5 h-5 text-primary" />
                    )
                  })()}
                </div>
                <div>
                  <h3 className="font-medium">{getOtherParticipant(selectedConversation).username}</h3>
                  <p className="text-sm text-muted-foreground">在线</p>
                </div>
              </div>

              <Card className="flex-1 flex flex-col overflow-hidden">
                <div
                  ref={privateScroll.containerRef}
                  onScroll={privateScroll.onScroll}
                  className="flex-1 overflow-y-auto p-4 space-y-4"
                >
                  {messagesError ? (
                    <div className="flex flex-col items-center justify-center h-full text-center">
                      <AlertCircle className="w-12 h-12 mb-4 text-muted-foreground" />
                      <p className="text-muted-foreground">{ERROR_TEXT}</p>
                    </div>
                  ) : messagesLoading ? (
                    <div className="flex flex-col items-center justify-center h-full">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
                      <p className="text-muted-foreground mt-2">{LOADING_TEXT}</p>
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full text-center">
                      <User className="w-16 h-16 rounded-full bg-muted/50 flex items-center justify-center mb-4 text-muted-foreground" />
                      <p className="text-muted-foreground">开始与 {getOtherParticipant(selectedConversation).username} 的对话</p>
                      <p className="text-sm text-muted-foreground mt-1">发送消息开始交流</p>
                    </div>
                  ) : (
                    messages.map((msg: TradeMessage) => {
                      const isOwn = msg.sender._id === user?._id
                      return (
                        <div key={msg._id} className={`flex gap-2 ${isOwn ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[70%] ${isOwn ? 'items-end' : 'items-start'}`}>
                            <div className={`px-4 py-2 rounded-2xl ${isOwn ? 'bg-primary text-white rounded-br-md' : 'bg-muted rounded-bl-md'}`}>
                              <p className="text-sm">{msg.content}</p>
                            </div>
                            <span className="text-xs text-muted-foreground mt-1 block">
                              {formatTime(msg.createdAt)}
                            </span>
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>

                {privateScroll.hasNewMessage && (
                  <div className="px-4 py-2 text-center border-t">
                    <Button variant="outline" size="sm" onClick={privateScroll.jumpToBottom}>
                      有新消息
                    </Button>
                  </div>
                )}

                <div className="p-4 border-t">
                  <div className="flex gap-3">
                    <EmojiPicker onEmojiSelect={(emoji) => setMessageInput(prev => prev + emoji)} />
                    <Input
                      value={messageInput}
                      onChange={(e) => setMessageInput(e.target.value)}
                      placeholder="输入消息..."
                      className="flex-1"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && messageInput.trim()) {
                          handleSendMessage()
                        }
                      }}
                    />
                    <Button
                      onClick={handleSendMessage}
                      disabled={!messageInput.trim() || sendMessageMutation.isPending}
                    >
                      {sendMessageMutation.isPending ? '发送中...' : '发送'}
                    </Button>
                  </div>
                </div>
              </Card>
            </>
          ) : selectedGroupChat ? (
            <>
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-4">
                  <Button variant="ghost" size="icon" onClick={handleBack}>
                    <ArrowLeft className="w-5 h-5" />
                  </Button>
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white font-bold">
                    {selectedGroupChat.name[0]}
                  </div>
                  <div>
                    <h3 className="font-medium">{selectedGroupChat.name}</h3>
                    <p className="text-sm text-muted-foreground">{selectedGroupChat.members.length} 名成员</p>
                  </div>
                </div>
                {/* 检查是否为群聊管理员或群主 */}
                {(() => {
                  const currentMember = selectedGroupChat.members.find(m => m.user._id === user?._id)
                  const isAdmin = currentMember?.role === 'owner' || currentMember?.role === 'admin'
                  return isAdmin && (
                    <Button onClick={() => setShowInviteDialog(true)}>
                      <UserPlus className="w-4 h-4 mr-2" />
                      邀请成员
                    </Button>
                  )
                })()}
              </div>

              <Card className="flex-1 flex flex-col overflow-hidden">
                <div
                  ref={groupScroll.containerRef}
                  onScroll={groupScroll.onScroll}
                  className="flex-1 overflow-y-auto p-4 space-y-4"
                >
                  {groupMessagesError ? (
                    <div className="flex flex-col items-center justify-center h-full text-center">
                      <AlertCircle className="w-12 h-12 mb-4 text-muted-foreground" />
                      <p className="text-muted-foreground">{ERROR_TEXT}</p>
                    </div>
                  ) : groupMessagesLoading ? (
                    <div className="flex flex-col items-center justify-center h-full">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
                      <p className="text-muted-foreground mt-2">{LOADING_TEXT}</p>
                    </div>
                  ) : groupMessages.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full text-center">
                      <UsersRound className="w-16 h-16 rounded-full bg-muted/50 flex items-center justify-center mb-4 text-muted-foreground" />
                      <p className="text-muted-foreground">开始在 {selectedGroupChat.name} 中聊天</p>
                      <p className="text-sm text-muted-foreground mt-1">发送消息开始交流</p>
                    </div>
                  ) : (
                    groupMessages.map((msg: GroupMessage) => {
                      const isOwn = msg.sender._id === user?._id
                      return (
                        <div key={msg._id} className={`flex gap-2 ${isOwn ? 'justify-end' : 'justify-start'}`}>
                          {!isOwn && (
                            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                              {msg.sender.avatar ? (
                                <img src={msg.sender.avatar} alt={msg.sender.username} className="w-full h-full rounded-full object-cover" loading="lazy" decoding="async" />
                              ) : (
                                <User className="w-4 h-4 text-primary" />
                              )}
                            </div>
                          )}
                          <div className={`max-w-[70%] ${isOwn ? 'items-end' : 'items-start'}`}>
                            {!isOwn && (
                              <span className="text-xs text-muted-foreground">{msg.sender.username}</span>
                            )}
                            <div className={`px-4 py-2 rounded-2xl ${isOwn ? 'bg-primary text-white rounded-br-md' : 'bg-muted rounded-bl-md'}`}>
                              {msg.type === 'image' ? (
                                <div className="space-y-2">
                                  <a href={msg.content} target="_blank" rel="noreferrer" className="block">
                                    <img
                                      src={msg.content}
                                      alt="群聊图片"
                                      className="max-h-64 max-w-full rounded-lg object-contain"
                                      loading="lazy"
                                      decoding="async"
                                    />
                                  </a>
                                  {!!msg.recognizedCards?.length && (
                                    <div className={`rounded-lg p-2 ${isOwn ? 'bg-white/10' : 'bg-background/60'}`}>
                                      <div className={`flex items-center gap-1 text-[11px] mb-1.5 ${isOwn ? 'text-white/80' : 'text-muted-foreground'}`}>
                                        <ScanLine className="h-3 w-3" />识别到卡牌
                                      </div>
                                      <div className="flex flex-wrap gap-1.5">
                                        {msg.recognizedCards.slice(0, 4).map((card, idx) => (
                                          <button
                                            key={`${card.itemNo}-${idx}`}
                                            type="button"
                                            title={`在卡册中查看 ${card.itemName}`}
                                            onClick={(e) => {
                                              e.stopPropagation()
                                              e.preventDefault()
                                              navigate(`/inventory?search=${encodeURIComponent(card.itemName)}`)
                                            }}
                                            className={`flex items-center gap-1.5 rounded-md px-1.5 py-1 max-w-[150px] ${isOwn ? 'bg-white/15 hover:bg-white/25' : 'bg-muted hover:bg-muted/70'}`}
                                          >
                                            <span className="h-9 w-6 shrink-0 rounded overflow-hidden bg-background/40">
                                              {card.imageUrl && (
                                                <ProxiedCardImage src={card.imageUrl} alt={card.itemName} wrapperClassName="h-full w-full" className="h-full w-full object-cover" />
                                              )}
                                            </span>
                                            <span className="text-xs truncate">{card.itemName}</span>
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <p className="text-sm whitespace-pre-wrap break-words">{msg.content}</p>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground mt-1 block">
                              {formatTime(msg.createdAt)}
                            </span>
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>

                {groupScroll.hasNewMessage && (
                  <div className="px-4 py-2 text-center border-t">
                    <Button variant="outline" size="sm" onClick={groupScroll.jumpToBottom}>
                      有新消息
                    </Button>
                  </div>
                )}

                <div className="p-4 border-t">
                  <input
                    ref={groupImageInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/gif,image/webp"
                    className="hidden"
                    onChange={handleGroupImageChange}
                  />
                  <div className="flex gap-3">
                    <EmojiPicker onEmojiSelect={(emoji) => setGroupMessageInput(prev => prev + emoji)} />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      title="发送图片"
                      disabled={uploadingGroupImage || sendGroupImageMutation.isPending}
                      onClick={() => groupImageInputRef.current?.click()}
                    >
                      <ImageIcon className="w-4 h-4" />
                    </Button>
                    <Input
                      value={groupMessageInput}
                      onChange={(e) => setGroupMessageInput(e.target.value)}
                      placeholder="输入群聊消息..."
                      className="flex-1"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && groupMessageInput.trim()) {
                          handleSendGroupMessage()
                        }
                      }}
                    />
                    <Button
                      onClick={handleSendGroupMessage}
                      disabled={!groupMessageInput.trim() || sendGroupMessageMutation.isPending}
                    >
                      {sendGroupMessageMutation.isPending ? '发送中...' : '发送'}
                    </Button>
                  </div>
                </div>
              </Card>
            </>
          ) : null}
        </div>
      )}

      {/* 邀请成员对话框 */}
      <Dialog open={showInviteDialog} onOpenChange={setShowInviteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>邀请成员加入群聊</DialogTitle>
            <DialogDescription>
              搜索并选择用户邀请他们加入 {selectedGroupChat?.name}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="搜索用户（用户名、邮箱或用户ID）"
                className="pl-10"
                value={userSearchQuery}
                onChange={(e) => setUserSearchQuery(e.target.value)}
              />
            </div>

            {/* 搜索结果 */}
            {searchUsersData?.data?.length > 0 && (
              <div className="max-h-[300px] overflow-y-auto space-y-2 border rounded-lg p-2">
                {searchUsersData.data.map((searchUser: any) => {
                  // 检查用户是否已在群聊中
                  const isAlreadyMember = selectedGroupChat?.members.some(
                    m => m.user._id === searchUser._id
                  )
                  // 检查用户是否已被选中
                  const isSelected = selectedUserIds.includes(searchUser._id)
                  
                  return (
                    <div
                      key={searchUser._id}
                      className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition-colors ${
                        isSelected ? 'bg-primary/10' : 'hover:bg-muted'
                      } ${isAlreadyMember ? 'opacity-50 cursor-not-allowed' : ''}`}
                      onClick={() => {
                        if (!isAlreadyMember) {
                          if (isSelected) {
                            setSelectedUserIds(prev => prev.filter(id => id !== searchUser._id))
                          } else {
                            setSelectedUserIds(prev => [...prev, searchUser._id])
                          }
                        }
                      }}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                          <User className="w-5 h-5 text-primary" />
                        </div>
                        <div>
                          <p className="font-medium">{searchUser.username}</p>
                          {searchUser.email && (
                            <p className="text-sm text-muted-foreground">{searchUser.email}</p>
                          )}
                        </div>
                      </div>
                      {isAlreadyMember && (
                        <Badge variant="outline">已在群中</Badge>
                      )}
                      {isSelected && !isAlreadyMember && (
                        <CheckCircle className="w-5 h-5 text-primary" />
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {/* 搜索提示（与防抖后的查询保持一致） */}
            {debouncedUserSearchQuery.trim().length >= 2 && !searchUsersData && (
              <div className="text-center py-4 text-muted-foreground">{LOADING_TEXT}</div>
            )}
            {debouncedUserSearchQuery.trim().length > 0 && searchUsersData?.data?.length === 0 && (
              <div className="text-center py-4 text-muted-foreground">
                未找到匹配的用户
              </div>
            )}

            {/* 已选择的用户 */}
            {selectedUserIds.length > 0 && (
              <div>
                <p className="text-sm font-medium mb-2">已选择 {selectedUserIds.length} 人</p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setShowInviteDialog(false)
              setSelectedUserIds([])
              setUserSearchQuery('')
            }}>
              取消
            </Button>
            <Button
              onClick={() => addGroupMembersMutation.mutate(selectedUserIds)}
              disabled={selectedUserIds.length === 0 || addGroupMembersMutation.isPending}
            >
              {addGroupMembersMutation.isPending ? '邀请中...' : '确认邀请'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

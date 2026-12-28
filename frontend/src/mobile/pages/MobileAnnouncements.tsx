import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pin, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  ConfirmSheet,
  EmptyState,
  ErrorState,
  ListSkeleton,
  MButton,
  Segmented,
  Sheet,
  SubHeader,
} from '@/components/mobile'
import { announcementService, type Announcement } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { useMobileTheme } from '@/mobile/theme'

type Tab = 'all' | 'announcement' | 'update' | 'event' | 'important'
const TYPE_LABEL: Record<string, string> = {
  announcement: '公告', update: '更新', event: '活动', important: '重要',
}
const TYPE_TONE: Record<string, string> = {
  announcement: 'bg-m-brand/15 text-m-brand',
  update: 'bg-m-success/15 text-m-success',
  event: 'bg-m-gold/15 text-m-gold',
  important: 'bg-m-danger/15 text-m-danger',
}

type Form = { title: string; content: string; type: string; priority: string; isPinned: boolean }
const emptyForm: Form = { title: '', content: '', type: 'announcement', priority: 'normal', isPinned: false }

export default function MobileAnnouncements() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const theme = useMobileTheme()
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin'
  const [tab, setTab] = useState<Tab>('all')
  const [detail, setDetail] = useState<Announcement | null>(null)
  const [editing, setEditing] = useState<Announcement | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState<Form>(emptyForm)
  const [deleteTarget, setDeleteTarget] = useState<Announcement | null>(null)

  const query = useQuery({
    queryKey: ['announcements', tab],
    queryFn: () => announcementService.getAnnouncements({ type: tab === 'all' ? undefined : tab, limit: 50 }),
  })

  const saveMutation = useMutation({
    mutationFn: () => (editing
      ? announcementService.updateAnnouncement(editing._id, form)
      : announcementService.createAnnouncement(form)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['announcements'] })
      setEditing(null); setFormOpen(false); setForm(emptyForm)
      toast.success(editing ? '公告已更新' : '公告已发布')
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } } }
      toast.error(e?.response?.data?.message || '保存失败，请重试')
    },
  })
  const deleteMutation = useMutation({
    mutationFn: (id: string) => announcementService.deleteAnnouncement(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['announcements'] })
      setDeleteTarget(null); setDetail(null)
      toast.success('公告已删除')
    },
    onError: () => toast.error('删除失败，请重试'),
  })

  const all: Announcement[] = query.data?.data || []
  const items = tab === 'all' ? all : all.filter((a) => a.type === tab)
  const openCreate = () => { setEditing(null); setForm(emptyForm); setFormOpen(true) }
  const openEdit = (a: Announcement) => {
    setEditing(a)
    setForm({ title: a.title, content: a.content, type: a.type, priority: a.priority, isPinned: a.isPinned })
    setFormOpen(true)
  }

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader
        title="公告中心"
        onBack={() => history.back()}
        right={isAdmin ? (
          <button type="button" onClick={openCreate} aria-label="发布公告" className="grid h-10 w-10 place-items-center rounded-full text-m-brand"><Plus className="h-5 w-5" /></button>
        ) : undefined}
      />
      <Segmented<Tab>
        ariaLabel="公告分类"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'all', label: '全部' },
          { value: 'announcement', label: '公告' },
          { value: 'update', label: '更新' },
          { value: 'event', label: '活动' },
          { value: 'important', label: '重要' },
        ]}
      />

      {query.isLoading ? <ListSkeleton count={5} /> : query.isError && items.length === 0 ? (
        <ErrorState message="公告没能加载出来" onRetry={query.refetch} />
      ) : items.length === 0 ? (
        <EmptyState title="暂无公告" description="系统公告与活动消息会出现在这里。" />
      ) : (
        <div className="space-y-2.5">
          {items.map((a) => (
            <button key={a._id} type="button" onClick={() => setDetail(a)} className="w-full rounded-m-md border border-m-line bg-m-surface p-3.5 text-left">
              <div className="flex items-center gap-2">
                {a.isPinned ? <Pin className="h-3.5 w-3.5 flex-none text-m-gold" aria-label="置顶" /> : null}
                <span className={`flex-none rounded-md px-1.5 py-0.5 text-m-2xs font-bold ${TYPE_TONE[a.type] || 'bg-m-surface3 text-m-text2'}`}>{TYPE_LABEL[a.type] || a.type}</span>
                <span className="min-w-0 flex-1 truncate text-m-xs text-m-text3">{new Date(a.createdAt).toLocaleDateString('zh-CN')}</span>
              </div>
              <p className="mt-2 truncate text-m-sm font-bold">{a.title}</p>
              <p className="mt-1 line-clamp-2 text-m-xs text-m-text3">{a.content}</p>
            </button>
          ))}
        </div>
      )}

      {/* 详情 */}
      <Sheet
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        theme={theme}
        title={detail?.title || ''}
        description={detail ? `${TYPE_LABEL[detail.type] || detail.type} · ${new Date(detail.createdAt).toLocaleDateString('zh-CN')}` : ''}
        footer={isAdmin && detail ? (
          <>
            <MButton variant="ghost" className="flex-1" onClick={() => openEdit(detail)}>编辑</MButton>
            <MButton variant="danger" className="flex-1" onClick={() => setDeleteTarget(detail)}><Trash2 className="h-4 w-4" />删除</MButton>
          </>
        ) : undefined}
      >
        {detail ? <p className="whitespace-pre-wrap break-words text-m-sm leading-relaxed text-m-text2">{detail.content}</p> : null}
      </Sheet>

      {/* 管理员发布/编辑 */}
      <Sheet
        open={formOpen}
        onClose={() => { setEditing(null); setFormOpen(false); setForm(emptyForm) }}
        theme={theme}
        title={editing ? '编辑公告' : '发布公告'}
        description="仅管理员可见"
        footer={
          <MButton block disabled={!form.title.trim() || !form.content.trim() || saveMutation.isPending} onClick={() => saveMutation.mutate()}>
            {saveMutation.isPending ? '保存中…' : '保存'}
          </MButton>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="ann-title" className="mb-1.5 block text-m-xs font-semibold">标题</label>
            <input id="ann-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="h-[44px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm outline-none" />
          </div>
          <div>
            <label htmlFor="ann-content" className="mb-1.5 block text-m-xs font-semibold">正文</label>
            <textarea id="ann-content" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} rows={5} className="w-full resize-none rounded-[12px] border border-m-line bg-m-surface2 p-3 text-m-sm outline-none" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="h-[44px] rounded-[12px] border border-m-line bg-m-surface2 px-2 text-m-sm outline-none">
              {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="h-[44px] rounded-[12px] border border-m-line bg-m-surface2 px-2 text-m-sm outline-none">
              <option value="low">低</option><option value="normal">普通</option><option value="high">高</option><option value="urgent">紧急</option>
            </select>
          </div>
          <button type="button" onClick={() => setForm({ ...form, isPinned: !form.isPinned })} className="flex min-h-[44px] w-full items-center justify-between rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm">
            <span>置顶公告</span>
            <span className={`rounded-md px-2 py-1 text-m-2xs ${form.isPinned ? 'bg-m-gold/15 text-m-gold' : 'bg-m-surface3 text-m-text2'}`}>{form.isPinned ? '是' : '否'}</span>
          </button>
        </div>
      </Sheet>

      <ConfirmSheet
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        theme={theme}
        danger
        title="删除这条公告？"
        description="删除后用户将无法再看到这条公告。"
        confirmText="删除公告"
        loading={deleteMutation.isPending}
        onConfirm={() => { if (deleteTarget) deleteMutation.mutate(deleteTarget._id) }}
      />
    </div>
  )
}

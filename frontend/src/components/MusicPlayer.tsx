import React, { useState, useRef, useEffect, useCallback } from 'react'
import { Play, Pause, SkipForward, SkipBack, Volume2, VolumeX, ListMusic, Minimize2, Maximize2, X, Music2 } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { musicService } from '../services/api'

interface MusicPlayerProps {
  isAdmin?: boolean
}

export function MusicPlayer({ isAdmin = false }: MusicPlayerProps) {
  const [currentTrackIndex, setCurrentTrackIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [volume, setVolume] = useState(0.1)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [isMuted, setIsMuted] = useState(false)
  const [isMinimized, setIsMinimized] = useState(false)
  const [isHidden, setIsHidden] = useState(false)
  
  const audioRef = useRef<HTMLAudioElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const positionRef = useRef({ x: window.innerWidth - 80, y: window.innerHeight - 80 })
  const isDraggingRef = useRef(false)
  const dragOffsetRef = useRef({ x: 0, y: 0 })
  const animationFrameRef = useRef<number | null>(null)
  const startPosRef = useRef({ x: 0, y: 0 })
  const isMouseDownRef = useRef(false)

  const { data: musicData } = useQuery({
    queryKey: ['musicList'],
    queryFn: () => musicService.getMusicList(),
    retry: false,
    retryOnMount: false,
  })

  const musicList = musicData?.data || []

  const currentTrack = musicList[currentTrackIndex]

  // 格式化时间
  const formatTime = (seconds: number) => {
    if (isNaN(seconds)) return '0:00'
    const mins = Math.floor(seconds / 60)
    const secs = Math.floor(seconds % 60)
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }

  // 播放/暂停
  const togglePlay = () => {
    if (!audioRef.current || !currentTrack) return
    
    if (isPlaying) {
      audioRef.current.pause()
    } else {
      audioRef.current.play()
      // 增加播放次数
      musicService.incrementPlayCount(currentTrack._id).catch(() => {})
    }
    setIsPlaying(!isPlaying)
  }

  // 上一首
  const playPrevious = () => {
    if (musicList.length === 0) return
    const newIndex = (currentTrackIndex - 1 + musicList.length) % musicList.length
    setCurrentTrackIndex(newIndex)
    setIsPlaying(true)
  }

  // 下一首
  const playNext = () => {
    if (musicList.length === 0) return
    const newIndex = (currentTrackIndex + 1) % musicList.length
    setCurrentTrackIndex(newIndex)
    setIsPlaying(true)
  }

  // 处理时间更新
  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime)
    }
  }

  // 处理加载元数据
  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration)
    }
  }

  // 处理播放结束
  const handleEnded = () => {
    playNext()
  }

  // 处理进度条拖动
  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = parseFloat(e.target.value)
    if (audioRef.current) {
      audioRef.current.currentTime = time
      setCurrentTime(time)
    }
  }

  // 处理音量变化
  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const vol = parseFloat(e.target.value)
    setVolume(vol)
    if (audioRef.current) {
      audioRef.current.volume = vol
    }
    setIsMuted(vol === 0)
  }

  // 切换静音
  const toggleMute = () => {
    const newMuted = !isMuted
    setIsMuted(newMuted)
    if (audioRef.current) {
      audioRef.current.volume = newMuted ? 0 : volume || 0.1
    }
  }

  // 当曲目变化时播放
  useEffect(() => {
    if (audioRef.current && currentTrack && isPlaying) {
      audioRef.current.src = `http://localhost:8000${currentTrack.filePath}`
      audioRef.current.play()
      musicService.incrementPlayCount(currentTrack._id).catch(() => {})
    }
  }, [currentTrackIndex])

  // 初始化音量
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume
    }
  }, [])

  // 更新按钮位置的函数
  const updateButtonPosition = useCallback(() => {
    if (buttonRef.current) {
      buttonRef.current.style.left = `${positionRef.current.x}px`
      buttonRef.current.style.top = `${positionRef.current.y}px`
    }
  }, [])

  // 初始化按钮位置
  useEffect(() => {
    updateButtonPosition()
  }, [updateButtonPosition])

  // 判断是否是拖动（移动超过5像素认为是拖动）
  const isDragDistance = (x: number, y: number) => {
    const dx = Math.abs(x - startPosRef.current.x)
    const dy = Math.abs(y - startPosRef.current.y)
    return dx > 5 || dy > 5
  }

  // 拖动相关的事件处理
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    isDraggingRef.current = false
    isMouseDownRef.current = true
    dragOffsetRef.current = {
      x: e.clientX - positionRef.current.x,
      y: e.clientY - positionRef.current.y
    }
    startPosRef.current = { x: e.clientX, y: e.clientY }
    if (buttonRef.current) {
      buttonRef.current.style.cursor = 'grabbing'
    }
  }, [])

  const handleMouseMove = useCallback((e: MouseEvent) => {
    // 必须先按下鼠标才能拖动
    if (!isMouseDownRef.current) return
    
    // 判断是否开始拖动
    if (!isDraggingRef.current && isDragDistance(e.clientX, e.clientY)) {
      isDraggingRef.current = true
    }
    
    if (!isDraggingRef.current) return
    
    let newX = e.clientX - dragOffsetRef.current.x
    let newY = e.clientY - dragOffsetRef.current.y
    
    // 限制按钮在视窗内
    const buttonSize = 56
    newX = Math.max(0, Math.min(newX, window.innerWidth - buttonSize))
    newY = Math.max(0, Math.min(newY, window.innerHeight - buttonSize))
    
    positionRef.current = { x: newX, y: newY }
    
    // 使用 requestAnimationFrame 优化渲染
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current)
    }
    animationFrameRef.current = requestAnimationFrame(updateButtonPosition)
  }, [updateButtonPosition])

  const handleMouseUp = useCallback(() => {
    if (buttonRef.current) {
      buttonRef.current.style.cursor = 'grab'
    }
    isMouseDownRef.current = false
  }, [])

  // 触摸事件支持
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const touch = e.touches[0]
    isDraggingRef.current = false
    isMouseDownRef.current = true
    dragOffsetRef.current = {
      x: touch.clientX - positionRef.current.x,
      y: touch.clientY - positionRef.current.y
    }
    startPosRef.current = { x: touch.clientX, y: touch.clientY }
    if (buttonRef.current) {
      buttonRef.current.style.cursor = 'grabbing'
    }
  }, [])

  const handleTouchMove = useCallback((e: TouchEvent) => {
    // 必须先触摸才能拖动
    if (!isMouseDownRef.current) return
    
    if (!isDraggingRef.current) {
      const touch = e.touches[0]
      if (isDragDistance(touch.clientX, touch.clientY)) {
        isDraggingRef.current = true
      }
    }
    
    if (!isDraggingRef.current) return
    e.preventDefault()
    
    const touch = e.touches[0]
    let newX = touch.clientX - dragOffsetRef.current.x
    let newY = touch.clientY - dragOffsetRef.current.y
    
    // 限制按钮在视窗内
    const buttonSize = 56
    newX = Math.max(0, Math.min(newX, window.innerWidth - buttonSize))
    newY = Math.max(0, Math.min(newY, window.innerHeight - buttonSize))
    
    positionRef.current = { x: newX, y: newY }
    
    // 使用 requestAnimationFrame 优化渲染
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current)
    }
    animationFrameRef.current = requestAnimationFrame(updateButtonPosition)
  }, [updateButtonPosition])

  // 处理触摸结束 - 如果是拖动则阻止点击事件
  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    if (isDraggingRef.current) {
      e.preventDefault()
    }
    isMouseDownRef.current = false
  }, [])

  // 处理点击事件 - 只有当不是拖动时才触发
  const handleButtonClick = useCallback(() => {
    // 如果移动距离超过5像素，认为是拖动，不触发点击
    if (!isDraggingRef.current) {
      setIsHidden(false)
    }
    isDraggingRef.current = false
  }, [])

  // 添加全局鼠标事件监听
  useEffect(() => {
    window.addEventListener('mousemove', handleMouseMove, { passive: true })
    window.addEventListener('touchmove', handleTouchMove, { passive: false })
    
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('touchmove', handleTouchMove)
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current)
      }
    }
  }, [handleMouseMove, handleTouchMove])

  if (musicList.length === 0) {
    return null
  }

  return (
    <>
      {/* 浮动显示按钮 - 当播放器隐藏时显示 */}
      {isHidden && (
        <button
          ref={buttonRef}
          onClick={handleButtonClick}
          onMouseDown={handleMouseDown}
          onMouseUp={(e) => {
            if (isDraggingRef.current) {
              e.preventDefault()
              e.stopPropagation()
            }
            isMouseDownRef.current = false
          }}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          style={{
            position: 'fixed',
            left: positionRef.current.x,
            top: positionRef.current.y,
            zIndex: 9999,
            cursor: 'grab',
            touchAction: 'none'
          }}
          className="bg-purple-600 hover:bg-purple-700 text-white p-4 rounded-full shadow-lg transition-all hover:scale-110 select-none active:scale-95"
          title="拖动移动位置，点击显示播放器"
        >
          <Music2 className="w-7 h-7" />
        </button>
      )}

      {/* Audio Element - 始终保留，确保音乐继续播放 */}
      {currentTrack && (
        <audio
          ref={audioRef}
          src={`http://localhost:8000${currentTrack.filePath}`}
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={handleLoadedMetadata}
          onEnded={handleEnded}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
        />
      )}

      {/* 播放器主体 */}
      {!isHidden && (
        <div className="fixed bottom-0 left-0 right-0 z-40">
          {isMinimized ? (
            // 最小化模式
            <div className="bg-gray-900/95 backdrop-blur-md border-t border-gray-700">
              <div className="max-w-7xl mx-auto px-4 py-3">
                <div className="flex items-center gap-4">
                  {/* 简单控制 */}
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className="w-10 h-10 bg-gradient-to-br from-purple-500 to-blue-500 rounded-lg flex items-center justify-center flex-shrink-0">
                      <ListMusic className="w-5 h-5 text-white" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-white font-medium truncate">
                        {currentTrack?.title || '未选择音乐'}
                      </p>
                    </div>
                  </div>
                  
                  {/* 播放控制 */}
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <button
                      onClick={playPrevious}
                      className="text-gray-400 hover:text-white transition-colors p-2 hover:bg-gray-800 rounded-lg"
                      disabled={musicList.length === 0}
                    >
                      <SkipBack className="w-5 h-5" />
                    </button>
                    <button
                      onClick={togglePlay}
                      className="w-10 h-10 bg-white rounded-full flex items-center justify-center text-gray-900 hover:scale-105 transition-transform shadow-lg"
                      disabled={!currentTrack}
                    >
                      {isPlaying ? (
                        <Pause className="w-5 h-5 fill-current" />
                      ) : (
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      )}
                    </button>
                    <button
                      onClick={playNext}
                      className="text-gray-400 hover:text-white transition-colors p-2 hover:bg-gray-800 rounded-lg"
                      disabled={musicList.length === 0}
                    >
                      <SkipForward className="w-5 h-5" />
                    </button>
                    <button
                      onClick={() => setIsMinimized(false)}
                      className="text-gray-400 hover:text-white transition-colors p-2 bg-gray-800 hover:bg-gray-700 rounded-lg"
                      title="展开播放器"
                    >
                      <Maximize2 className="w-5 h-5" />
                    </button>
                    <button
                      onClick={() => setIsHidden(true)}
                      className="text-gray-400 hover:text-white transition-colors p-2 bg-gray-800 hover:bg-gray-700 rounded-lg"
                      title="隐藏播放器"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            // 完整模式
            <div className="bg-gray-900/95 backdrop-blur-md border-t border-gray-700">
              <div className="max-w-7xl mx-auto px-4 py-3">
                <div className="flex items-center gap-4">
                  {/* Track Info */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-10 h-10 bg-gradient-to-br from-purple-500 to-blue-500 rounded-lg flex items-center justify-center flex-shrink-0">
                      <ListMusic className="w-5 h-5 text-white" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-white font-medium truncate">
                        {currentTrack?.title || '未选择音乐'}
                      </p>
                      <p className="text-gray-400 text-sm truncate">
                        {currentTrack?.artist || '未知艺术家'}
                      </p>
                    </div>
                  </div>

                  {/* Controls */}
                  <div className="flex flex-col items-center gap-2 flex-1 max-w-md">
                    <div className="flex items-center gap-3 flex-shrink-0">
                      <button
                        onClick={playPrevious}
                        className="text-gray-400 hover:text-white transition-colors p-2 hover:bg-gray-800 rounded-lg"
                        disabled={musicList.length === 0}
                      >
                        <SkipBack className="w-5 h-5" />
                      </button>
                      <button
                        onClick={togglePlay}
                        className="w-10 h-10 bg-white rounded-full flex items-center justify-center text-gray-900 hover:scale-105 transition-transform shadow-lg"
                        disabled={!currentTrack}
                      >
                        {isPlaying ? (
                          <Pause className="w-5 h-5 fill-current" />
                        ) : (
                          <Play className="w-5 h-5 fill-current ml-0.5" />
                        )}
                      </button>
                      <button
                        onClick={playNext}
                        className="text-gray-400 hover:text-white transition-colors p-2 hover:bg-gray-800 rounded-lg"
                        disabled={musicList.length === 0}
                      >
                        <SkipForward className="w-5 h-5" />
                      </button>
                    </div>

                    {/* Progress Bar */}
                    <div className="flex items-center gap-3 w-full">
                      <span className="text-gray-400 text-xs w-12 text-right flex-shrink-0">
                        {formatTime(currentTime)}
                      </span>
                      <input
                        type="range"
                        min="0"
                        max={duration || 100}
                        value={currentTime}
                        onChange={handleSeek}
                        className="flex-1 h-1.5 bg-gray-700 rounded-full appearance-none cursor-pointer accent-purple-500"
                      />
                      <span className="text-gray-400 text-xs w-12 flex-shrink-0">
                        {formatTime(duration)}
                      </span>
                    </div>
                  </div>

                  {/* Volume & Minimize */}
                  <div className="flex items-center gap-4 justify-end flex-shrink-0">
                    <div className="flex items-center gap-3">
                      <button
                        onClick={toggleMute}
                        className="text-gray-400 hover:text-white transition-colors p-2 hover:bg-gray-800 rounded-lg"
                      >
                        {isMuted || volume === 0 ? (
                          <VolumeX className="w-5 h-5" />
                        ) : (
                          <Volume2 className="w-5 h-5" />
                        )}
                      </button>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={isMuted ? 0 : volume}
                        onChange={handleVolumeChange}
                        className="w-24 h-1.5 bg-gray-700 rounded-full appearance-none cursor-pointer accent-purple-500"
                      />
                    </div>
                    <button
                      onClick={() => setIsMinimized(true)}
                      className="text-gray-400 hover:text-white transition-colors p-2 bg-gray-800 hover:bg-gray-700 rounded-lg"
                      title="最小化播放器"
                    >
                      <Minimize2 className="w-5 h-5" />
                    </button>
                    <button
                      onClick={() => setIsHidden(true)}
                      className="text-gray-400 hover:text-white transition-colors p-2 bg-gray-800 hover:bg-gray-700 rounded-lg"
                      title="隐藏播放器"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  )
}

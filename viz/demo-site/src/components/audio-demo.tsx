import { useRef, useState } from "react"
import { AudioLines, Pause, Play } from "lucide-react"

const AUDIO_SRC = "/audio/call-demo-vacancy.mp3"

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return "0:00"
  const total = Math.floor(seconds)
  const min = Math.floor(total / 60)
  const sec = String(total % 60).padStart(2, "0")
  return `${min}:${sec}`
}

/**
 * 「通話デモを聴く」再現音声プレーヤー。
 * 音声は Amazon Polly による再現(AI 側 = Kazuha / 実通話フローと同一ボイス、
 * お客様側 = Takumi)で、実際の通話録音ではないことを明記する。
 * 音源ファイルが無い環境では自動的に非表示になる。
 */
export function AudioDemo() {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [hasError, setHasError] = useState(false)

  if (hasError) return null

  const togglePlay = () => {
    const audio = audioRef.current
    if (audio === null) return
    if (isPlaying) {
      audio.pause()
    } else {
      void audio.play().catch(() => setHasError(true))
    }
  }

  const handleSeek = (event: React.ChangeEvent<HTMLInputElement>) => {
    const audio = audioRef.current
    if (audio === null || duration === 0) return
    const next = (Number(event.target.value) / 100) * duration
    audio.currentTime = next
    setCurrentTime(next)
  }

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0

  return (
    <div className="w-full max-w-xl rounded-2xl border border-white/20 bg-white/10 p-4 shadow-lg backdrop-blur-md sm:p-5">
      <audio
        ref={audioRef}
        src={AUDIO_SRC}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false)
          setCurrentTime(0)
        }}
        onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
        onError={() => setHasError(true)}
      />
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? "通話デモを一時停止" : "通話デモを再生"}
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-300 to-emerald-300 text-brand-navy-deep shadow-md transition-transform duration-150 hover:scale-105 focus-visible:outline-2 focus-visible:outline-white"
        >
          {isPlaying ? (
            <Pause className="size-5 fill-current" aria-hidden="true" />
          ) : (
            <Play className="ml-0.5 size-5 fill-current" aria-hidden="true" />
          )}
        </button>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-bold text-white">
            <AudioLines
              className={`size-4 text-teal-300 ${isPlaying ? "animate-pulse" : ""}`}
              aria-hidden="true"
            />
            通話デモを聴く — 空室確認の応対例
          </p>
          <div className="mt-2 flex items-center gap-2.5">
            <input
              type="range"
              min={0}
              max={100}
              step={0.1}
              value={progressPercent}
              onChange={handleSeek}
              aria-label="再生位置"
              className="audio-range h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/25"
              style={{
                background: `linear-gradient(90deg, oklch(0.85 0.12 180) ${progressPercent}%, oklch(1 0 0 / 0.25) ${progressPercent}%)`,
              }}
            />
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-white/70">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>
        </div>
      </div>
      <p className="mt-2.5 text-[11px] leading-relaxed text-white/60">
        ※ 音声合成(Amazon Polly)による再現で、実際の通話録音ではありません。AI 側は実際の通話と同じ音声、お客様側も合成音声です。
      </p>
    </div>
  )
}

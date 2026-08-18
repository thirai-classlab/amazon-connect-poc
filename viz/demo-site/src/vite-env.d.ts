/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** データ取得モード: "live"(既定・静的 JSON を試行し失敗時モック)/ "mock"(モック固定・現状と完全一致) */
  readonly VITE_DATA_MODE?: "live" | "mock"
  /** 静的スナップショット JSON のベースパス(既定 "/data")。同一オリジンのみ想定 */
  readonly VITE_API_BASE?: string
}

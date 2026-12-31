//! 官网分发渠道的 Windows 更新器：下载官网托管安装包并校验 SHA256 后静默安装。
//! 不依赖第三方签名密钥，更新清单由官网 /downloads/latest.json 提供。
use std::{
    path::PathBuf,
    process::Command,
    sync::atomic::{AtomicBool, Ordering},
};
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use tauri::{async_runtime::Mutex, ipc::Channel, Manager, State, WebviewWindow};

const MANIFEST_URL: &str = "http://124.221.208.31/downloads/latest.json";

#[derive(Default)]
pub struct UpdateState {
    stage: Mutex<Stage>,
    popover_dirty: AtomicBool,
}

// 后台写入之间可以并行，只有即将交给安装器时要求独占。
pub(crate) static WRITES: tauri::async_runtime::RwLock<()> =
    tauri::async_runtime::RwLock::const_new(());

pub(crate) fn handing_off() -> bool {
    WRITES.try_read().is_err()
}

#[tauri::command]
pub fn set_popover_draft(window: WebviewWindow, state: State<'_, UpdateState>, dirty: bool) {
    if window.label() == "popover" {
        state.popover_dirty.store(dirty, Ordering::Release);
    }
}

#[derive(Default)]
enum Stage {
    #[default]
    Idle,
    Downloaded { path: PathBuf, version: String },
    Installed,
}

struct FrozenWindows(Vec<WebviewWindow>);

impl FrozenWindows {
    fn freeze(window: &WebviewWindow) -> Result<Self, &'static str> {
        let mut frozen = Self(Vec::new());
        let error = "请先完成其他窗口中的操作，再退出安装";
        for view in window.webview_windows().into_values() {
            if !view.is_enabled().map_err(|_| error)? {
                return Err(error);
            }
            view.set_enabled(false).map_err(|_| error)?;
            frozen.0.push(view);
        }
        Ok(frozen)
    }
}

impl Drop for FrozenWindows {
    fn drop(&mut self) {
        for view in &self.0 {
            let _ = view.set_enabled(true);
        }
    }
}

fn windows_bundle() -> bool {
    cfg!(all(
        target_os = "windows",
        target_arch = "x86_64",
        not(debug_assertions)
    )) && matches!(
        tauri::utils::platform::bundle_type(),
        Some(tauri::utils::config::BundleType::Nsis)
    )
}

async fn fetch_manifest() -> Result<serde_json::Value, &'static str> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|_| "无法启动更新器")?;
    let response = client
        .get(MANIFEST_URL)
        .send()
        .await
        .map_err(|_| "无法读取官网更新清单")?;
    if !response.status().is_success() {
        return Err("无法读取官网更新清单");
    }
    response.json().await.map_err(|_| "更新清单格式错误")
}

fn manifest_entry<'a>(manifest: &'a serde_json::Value, version: &str) -> Option<(&'a str, &'a str)> {
    if manifest["version"].as_str() != Some(version) {
        return None;
    }
    let url = manifest["windows"]["url"].as_str()?;
    let sha256 = manifest["windows"]["sha256"].as_str()?;
    if url.is_empty() || !url.starts_with("http://124.221.208.31/downloads/") || sha256.len() != 64 {
        return None;
    }
    Some((url, sha256))
}

#[tauri::command]
pub async fn windows_update_matches(
    window: WebviewWindow,
    version: String,
) -> Result<bool, &'static str> {
    if window.label() != "main" || !windows_bundle() {
        return Ok(false);
    }
    let manifest = fetch_manifest().await?;
    Ok(manifest_entry(&manifest, &version).is_some())
}

#[tauri::command]
pub async fn install_update(
    window: WebviewWindow,
    state: State<'_, UpdateState>,
    version: String,
    progress: Channel<u8>,
) -> Result<(), &'static str> {
    if window.label() != "main" || !windows_bundle() {
        return Err("请从已安装的 Windows 工作台更新");
    }
    let mut stage = state.stage.try_lock().map_err(|_| "正在更新")?;
    if matches!(*stage, Stage::Installed) {
        return Ok(());
    }
    let manifest = fetch_manifest().await?;
    let (url, expected_sha) = manifest_entry(&manifest, &version)
        .ok_or("更新包与提示的版本不一致，请重新检查")?;

    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .build()
        .map_err(|_| "无法启动更新器")?;
    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|_| "下载未完成，请检查网络后重试")?;
    if !response.status().is_success() {
        return Err("下载未完成，请检查网络后重试");
    }
    let total = response.content_length().unwrap_or(0);
    let path = std::env::temp_dir().join(format!("StarAtlas-Setup-{version}.exe"));
    let mut file = std::fs::File::create(&path).map_err(|_| "无法写入临时目录")?;
    use std::io::Write;
    let mut hasher = Sha256::new();
    let mut downloaded = 0_u64;
    let mut last = 0_u8;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "下载未完成，请检查网络后重试")?
    {
        if chunk.is_empty() {
            break;
        }
        hasher.update(&chunk);
        file.write_all(&chunk).map_err(|_| "无法写入临时目录")?;
        downloaded += chunk.len() as u64;
        if total > 0 {
            let percent = ((downloaded * 100) / total).min(99) as u8;
            if percent > last {
                last = percent;
                let _ = progress.send(percent);
            }
        }
    }
    file.flush().map_err(|_| "无法写入临时目录")?;
    let actual = format!("{:x}", hasher.finalize());
    if !actual.eq_ignore_ascii_case(expected_sha) {
        let _ = std::fs::remove_file(&path);
        return Err("更新包校验失败，已停止安装");
    }
    let header = std::fs::read(&path).map_err(|_| "更新包读取失败")?;
    if !header.starts_with(b"MZ") {
        let _ = std::fs::remove_file(&path);
        return Err("更新包不是 Windows 可执行文件，已停止安装");
    }
    let _ = progress.send(100);
    *stage = Stage::Downloaded { path, version };
    Ok(())
}

#[tauri::command]
pub async fn finish_windows_update(
    window: WebviewWindow,
    version: String,
) -> Result<(), &'static str> {
    if window.label() != "main" || !windows_bundle() {
        return Err("请从已安装的 Windows 工作台更新");
    }
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = window.state::<UpdateState>();
        let stage = state.stage.try_lock().map_err(|_| "正在更新")?;
        let Stage::Downloaded { path, version: downloaded_version } = &*stage else {
            return Err("请先下载更新");
        };
        if downloaded_version != &version {
            return Err("版本已变化，请重新检查");
        }
        let _writes = WRITES
            .try_write()
            .map_err(|_| "还有修改正在写入，请稍后再试")?;
        let _windows = FrozenWindows::freeze(&window)?;
        if state.popover_dirty.load(Ordering::Acquire) {
            return Err("请先保存或清空托盘快捷面板里的草稿");
        }
        let timer = window.state::<crate::timer::TimerStore>();
        let agent = window.state::<crate::agent::AgentState>();
        let _timer = timer.idle_for_update()?;
        let _agent = agent.idle_for_update()?;
        #[cfg(windows)]
        let _connection = crate::agent::prepare_update(window.app_handle())?;
        Command::new(path)
            .arg("/S")
            .spawn()
            .map_err(|_| "无法启动安装器，请稍后重试")?;
        drop(_writes);
        drop(_windows);
        drop(stage);
        app.exit(0);
        Ok(())
    })
    .await
    .map_err(|_| "安装中断，请重试")?
}

#[tauri::command]
pub fn restart_after_update(
    window: WebviewWindow,
    state: State<'_, UpdateState>,
) -> Result<(), &'static str> {
    if window.label() != "main"
        || !state
            .stage
            .try_lock()
            .is_ok_and(|stage| matches!(*stage, Stage::Installed))
    {
        return Err("更新尚未安装完成");
    }
    if crate::timer::timer_get(window.state()).is_active(0) {
        return Err("请先结束本轮专注，再重启沉星");
    }
    window.app_handle().request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manifest_entry_validates_version_and_sha() {
        let manifest = serde_json::json!({
            "version": "3.26.0",
            "windows": {
                "url": "http://124.221.208.31/downloads/StarAtlas-Setup.exe",
                "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
            }
        });
        assert!(manifest_entry(&manifest, "3.26.0").is_some());
        assert!(manifest_entry(&manifest, "3.25.0").is_none());
        let bad = serde_json::json!({
            "version": "3.26.0",
            "windows": { "url": "https://evil.example/a.exe", "sha256": "short" }
        });
        assert!(manifest_entry(&bad, "3.26.0").is_none());
    }

    #[test]
    fn updates_exclude_in_flight_writes() {
        let gate = &WRITES;
        let first = gate.try_read().unwrap();
        let second = gate.try_read().unwrap();
        assert!(gate.try_write().is_err());
        drop((first, second));
        let _install = gate.try_write().unwrap();
        assert!(handing_off());
    }
}

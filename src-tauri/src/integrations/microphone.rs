//! System-wide microphone mute for the default capture device (Core Audio).
//!
//! Uses `IAudioEndpointVolume::GetMute` / `SetMute` on the default
//! communications capture endpoint (falling back to the console endpoint).
//! No administrator rights are needed.

#[cfg(windows)]
mod win {
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eCapture, eCommunications, eConsole, IMMDeviceEnumerator, MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
    };

    struct ComGuard(bool);

    impl ComGuard {
        fn enter() -> Self {
            let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            Self(hr.is_ok())
        }
    }

    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.0 {
                unsafe { CoUninitialize() };
            }
        }
    }

    fn endpoint_volume() -> Result<IAudioEndpointVolume, String> {
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("no audio device enumerator: {e}"))?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eCapture, eCommunications)
                .or_else(|_| enumerator.GetDefaultAudioEndpoint(eCapture, eConsole))
                .map_err(|_| "No microphone was found.".to_string())?;
            device
                .Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)
                .map_err(|e| format!("could not open the microphone volume control: {e}"))
        }
    }

    /// `Ok(true)` when the default microphone is muted.
    pub fn is_muted() -> Result<bool, String> {
        let _com = ComGuard::enter();
        unsafe { endpoint_volume()?.GetMute().map(|m| m.as_bool()).map_err(|e| e.to_string()) }
    }

    /// Mutes or unmutes the default microphone. Returns the new mute state.
    pub fn set_muted(muted: bool) -> Result<bool, String> {
        let _com = ComGuard::enter();
        let volume = endpoint_volume()?;
        unsafe { volume.SetMute(muted, std::ptr::null()).map_err(|e| e.to_string())? };
        Ok(muted)
    }
}

#[cfg(windows)]
pub use win::{is_muted, set_muted};

#[cfg(not(windows))]
pub fn is_muted() -> Result<bool, String> {
    Err("Microphone mute is only available on Windows.".into())
}

#[cfg(not(windows))]
pub fn set_muted(_muted: bool) -> Result<bool, String> {
    Err("Microphone mute is only available on Windows.".into())
}

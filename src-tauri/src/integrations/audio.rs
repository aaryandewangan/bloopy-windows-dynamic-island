//! Audio output devices: list active render endpoints and switch the default
//! output. Uses Core Audio plus the internal PolicyConfig object.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OutputDevice {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[cfg(windows)]
mod win {
    use windows::core::{GUID, HRESULT, PCWSTR};
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoGetClassObject, IClassFactory, CLSCTX_ALL,
    };
    use windows::Win32::System::Registry::{
        RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ,
    };

    use super::OutputDevice;

    const CLSID_POLICY_CONFIG: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);
    const IID_IPOLICY_CONFIG: GUID = GUID::from_u128(0xf8679f50_850a_41cf_9c72_430f290290c8);

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn reg_string(key: &str, value: &str) -> Option<String> {
        let subkey = wide(key);
        let val = wide(value);
        let mut size: u32 = 0;
        unsafe {
            let q = RegGetValueW(HKEY_LOCAL_MACHINE, PCWSTR(subkey.as_ptr()), PCWSTR(val.as_ptr()), RRF_RT_REG_SZ, None, None, Some(&mut size));
            if q.is_err() || size == 0 { return None; }
            let mut buf = vec![0u16; (size as usize) / 2 + 1];
            let r = RegGetValueW(HKEY_LOCAL_MACHINE, PCWSTR(subkey.as_ptr()), PCWSTR(val.as_ptr()), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as *mut _), Some(&mut size));
            if r.is_err() { return None; }
            let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
            Some(String::from_utf16_lossy(&buf[..len]))
        }
    }

    fn friendly_name(endpoint_id: &str) -> Option<String> {
        let (_, guid) = endpoint_id.rsplit_once(".{")?;
        let guid = guid.trim_end_matches('}');
        let key = format!("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Render\\{{{guid}}}\\Properties");
        if let Some(name) = reg_string(&key, "{a45c254e-df1c-4efd-8020-67d146a850e0},14") {
            if !name.trim().is_empty() { return Some(name); }
        }
        let desc = reg_string(&key, "{a45c254e-df1c-4efd-8020-67d146a850e0},2")?;
        match reg_string(&key, "{b3f8fa53-0004-438e-9003-51a46e139bfc},6") {
            Some(adapter) if !adapter.trim().is_empty() => Some(format!("{desc} ({adapter})")),
            _ => Some(desc),
        }
    }

    pub fn list() -> Result<Vec<OutputDevice>, String> {
        use windows::Win32::System::Com::CoTaskMemFree;
        let _com = ComGuard::enter();
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("no audio device enumerator: {e}"))?;
            let default_id = enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .ok()
                .and_then(|device| device.GetId().ok())
                .map(|id| {
                    let s = id.to_string().unwrap_or_default();
                    CoTaskMemFree(Some(id.0 as *const _));
                    s
                })
                .unwrap_or_default();
            let collection = enumerator
                .EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)
                .map_err(|e| format!("could not list audio outputs: {e}"))?;
            let count = collection.GetCount().unwrap_or(0);
            let mut outputs = Vec::new();
            for index in 0..count {
                let Ok(device) = collection.Item(index) else {
                    continue;
                };
                let Ok(id) = device.GetId() else {
                    continue;
                };
                let id_text = id.to_string().unwrap_or_default();
                CoTaskMemFree(Some(id.0 as *const _));
                if id_text.is_empty() {
                    continue;
                }
                let name = friendly_name(&id_text).unwrap_or_else(|| "Audio output".into());
                outputs.push(OutputDevice {
                    is_default: id_text == default_id,
                    id: id_text,
                    name,
                });
            }
            Ok(outputs)
        }
    }

    /// Switches the default output device for console, multimedia and
    /// communications roles through the internal PolicyConfig COM object.
    pub fn set_default(endpoint_id: &str) -> Result<(), String> {
        let _com = ComGuard::enter();
        let factory: IClassFactory =
            unsafe { CoGetClassObject(&CLSID_POLICY_CONFIG, CLSCTX_ALL, None) }
                .map_err(|e| format!("could not open the audio policy object: {e}"))?;
        let factory_raw = windows::core::Interface::as_raw(&factory);
        let mut raw: *mut core::ffi::c_void = std::ptr::null_mut();
        unsafe {
            let factory_vtbl = *(factory_raw as *mut *const *const core::ffi::c_void);
            let create: extern "system" fn(
                *mut core::ffi::c_void,
                *mut core::ffi::c_void,
                *const GUID,
                *mut *mut core::ffi::c_void,
            ) -> HRESULT = std::mem::transmute(*factory_vtbl.add(3));
            let hr = create(factory_raw, std::ptr::null_mut(), &IID_IPOLICY_CONFIG, &mut raw);
            if hr.0 < 0 {
                return Err(format!("could not create the audio policy object (0x{:08X})", hr.0 as u32));
            }
        }
        if raw.is_null() {
            return Err("the audio policy object was empty".into());
        }
        let id = wide(endpoint_id);
        let mut first_error: Option<HRESULT> = None;
        unsafe {
            let vtbl = *(raw as *mut *const *const core::ffi::c_void);
            let set_default: extern "system" fn(
                *mut core::ffi::c_void,
                PCWSTR,
                i32,
            ) -> HRESULT = std::mem::transmute(*vtbl.add(13));
            // 0 = eConsole, 1 = eMultimedia, 2 = eCommunications.
            for role in 0..=2 {
                let hr = set_default(raw, PCWSTR(id.as_ptr()), role);
                if hr.0 < 0 && first_error.is_none() {
                    first_error = Some(hr);
                }
            }
            let release: extern "system" fn(*mut core::ffi::c_void) -> u32 =
                std::mem::transmute(*vtbl.add(2));
            release(raw);
        }
        match first_error {
            Some(hr) => Err(format!("Windows rejected the output switch (HRESULT 0x{:08X})", hr.0 as u32)),
            None => Ok(()),
        }
    }

    struct ComGuard(bool);

    impl ComGuard {
        fn enter() -> Self {
            let hr = unsafe {
                windows::Win32::System::Com::CoInitializeEx(
                    None,
                    windows::Win32::System::Com::COINIT_MULTITHREADED,
                )
            };
            Self(hr.is_ok())
        }
    }

    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.0 {
                unsafe { windows::Win32::System::Com::CoUninitialize() };
            }
        }
    }
}

#[cfg(windows)]
pub use win::{list, set_default};

#[cfg(not(windows))]
pub fn list() -> Result<Vec<OutputDevice>, String> {
    Ok(Vec::new())
}

#[cfg(not(windows))]
pub fn set_default(_endpoint_id: &str) -> Result<(), String> {
    Err("Audio output switching is only available on Windows.".into())
}

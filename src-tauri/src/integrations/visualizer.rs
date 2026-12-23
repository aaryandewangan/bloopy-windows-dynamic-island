//! Live audio spectrum: WASAPI loopback on the default output device.
//! Samples stay in memory and are reduced to 16 normalized band levels.

pub const VISUALIZER_EVENT: &str = "bloop://visualizer";
pub const VISUALIZER_ERROR: &str = "bloop://visualizer-error";
pub const BANDS: usize = 16;

use std::sync::atomic::{AtomicBool, Ordering};

static RUNNING: AtomicBool = AtomicBool::new(false);
static STOP: AtomicBool = AtomicBool::new(false);

/// Computes 16 log-spaced band levels (0..1) from mono samples at `rate` Hz.
pub fn spectrum(samples: &[f32], rate: u32) -> Vec<f32> {
    let n = samples.len();
    if n < 64 || rate == 0 {
        return vec![0.0; BANDS];
    }
    let rate = rate as f32;
    let low = 60.0_f32;
    let high = 12000.0_f32.min(rate * 0.45);
    let mut out = Vec::with_capacity(BANDS);
    for band in 0..BANDS {
        let t = band as f32 / (BANDS - 1) as f32;
        let freq = low * (high / low).powf(t);
        let mut re = 0.0_f32;
        let mut im = 0.0_f32;
        let step = 2.506_628 / n as f32; // 2*pi/n
        let omega = 2.0 * std::f32::consts::PI * freq / rate;
        for (i, &sample) in samples.iter().enumerate() {
            let hann = 0.5 - 0.5 * (step * i as f32).cos();
            let angle = omega * i as f32;
            re += sample * hann * angle.cos();
            im -= sample * hann * angle.sin();
        }
        let mag = (re * re + im * im).sqrt() * 4.0 / n as f32;
        let db = 20.0 * (mag + 1e-6).log10();
        let level = ((db + 72.0) / 66.0).clamp(0.0, 1.0);
        out.push((level * 1000.0).round() / 1000.0);
    }
    out
}

pub fn start(app: tauri::AppHandle) -> Result<(), String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    STOP.store(false, Ordering::SeqCst);
    let spawned = std::thread::Builder::new()
        .name("bloop-visualizer".into())
        .spawn(move || {
            #[cfg(windows)]
            win::capture(app);
            #[cfg(not(windows))]
            {
                let _ = app.emit(VISUALIZER_ERROR, "Audio visualizer is only available on Windows.");
            }
            RUNNING.store(false, Ordering::SeqCst);
        });
    if let Err(error) = spawned {
        RUNNING.store(false, Ordering::SeqCst);
        return Err(format!("could not start the audio visualizer: {error}"));
    }
    Ok(())
}

pub fn stop() {
    STOP.store(true, Ordering::SeqCst);
}

#[cfg(windows)]
mod win {
    use std::sync::atomic::Ordering;
    use std::time::Duration;

    use tauri::Emitter;
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator,
        MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED,
    };

    use super::{spectrum, BANDS, RUNNING, STOP, VISUALIZER_ERROR, VISUALIZER_EVENT};

    pub fn capture(app: tauri::AppHandle) {
        let result = run(&app);
        if let Err(error) = result {
            let _ = app.emit(VISUALIZER_ERROR, &error);
        }
        let _ = app.emit(VISUALIZER_EVENT, &vec![0.0_f32; BANDS]);
    }

    fn run(app: &tauri::AppHandle) -> Result<(), String> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let outcome = capture_inner(app);
        unsafe { CoUninitialize() };
        RUNNING.store(false, Ordering::SeqCst);
        outcome
    }

    fn capture_inner(app: &tauri::AppHandle) -> Result<(), String> {
        let mut samples: Vec<f32> = Vec::with_capacity(4096);
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("no audio device enumerator: {e}"))?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .map_err(|_| "No audio output device was found.".to_string())?;
            let client: IAudioClient = device
                .Activate(CLSCTX_ALL, None)
                .map_err(|e| format!("could not open the audio output: {e}"))?;
            let format = client
                .GetMixFormat()
                .map_err(|e| format!("could not read the audio format: {e}"))?;
            let channels = (*format).nChannels.max(1) as usize;
            let rate = (*format).nSamplesPerSec;
            let bits = (*format).wBitsPerSample;
            let init = client.Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_LOOPBACK,
                1_000_000,
                0,
                format,
                None,
            );
            CoTaskMemFree(Some(format as *const _));
            init.map_err(|e| format!("could not start loopback capture: {e}"))?;
            let capture: IAudioCaptureClient = client
                .GetService()
                .map_err(|e| format!("could not open loopback capture: {e}"))?;
            client
                .Start()
                .map_err(|e| format!("could not start loopback capture: {e}"))?;

            while !STOP.load(Ordering::SeqCst) {
                std::thread::sleep(Duration::from_millis(50));
                loop {
                    let packet = capture.GetNextPacketSize().unwrap_or(0);
                    if packet == 0 {
                        break;
                    }
                    let mut data: *mut u8 = std::ptr::null_mut();
                    let mut frames: u32 = 0;
                    let mut flags: u32 = 0;
                    if capture
                        .GetBuffer(&mut data, &mut frames, &mut flags, None, None)
                        .is_err()
                    {
                        break;
                    }
                    let silent = flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0;
                    if !silent && !data.is_null() && frames > 0 {
                        push_samples(&mut samples, data, frames as usize, channels, bits);
                    }
                    let _ = capture.ReleaseBuffer(frames);
                }
                if samples.len() > 2048 {
                    let cut = samples.len() - 2048;
                    samples.drain(..cut);
                }
                if samples.len() >= 512 {
                    let window = &samples[samples.len() - samples.len().min(1024)..];
                    let _ = app.emit(VISUALIZER_EVENT, &spectrum(window, rate));
                }
            }
            let _ = client.Stop();
        }
        Ok(())
    }

    /// Downmixes interleaved 32-bit float or 16-bit PCM frames to mono.
    fn push_samples(samples: &mut Vec<f32>, data: *mut u8, frames: usize, channels: usize, bits: u16) {
        unsafe {
            for frame in 0..frames {
                let mut sum = 0.0_f32;
                for channel in 0..channels {
                    let index = frame * channels + channel;
                    let value = if bits == 32 {
                        *(data as *const f32).add(index)
                    } else if bits == 16 {
                        *(data as *const i16).add(index) as f32 / 32768.0
                    } else {
                        0.0
                    };
                    sum += value;
                }
                samples.push(sum / channels as f32);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silence_is_flat_and_tone_peaks() {
        assert!(spectrum(&[], 48_000).iter().all(|&v| v == 0.0));
        let samples: Vec<f32> = (0..1024)
            .map(|i| (2.0 * std::f32::consts::PI * 440.0 * i as f32 / 48_000.0).sin())
            .collect();
        let bands = spectrum(&samples, 48_000);
        assert_eq!(bands.len(), BANDS);
        let peak = bands.iter().cloned().fold(0.0, f32::max);
        assert!(peak > 0.35, "expected audible 440 Hz tone, peak={peak}");
    }
}

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// Instruct NVIDIA Optimus and AMD PowerXpress graphics drivers to prefer the
// power-saving integrated GPU (iGPU) instead of waking up the discrete GPU
// (e.g. RTX 3050) for this desktop utility.
#[no_mangle]
pub static NvOptimusEnablement: u32 = 0x00000000;

#[no_mangle]
pub static AmdPowerXpressRequestHighPerformance: i32 = 0;

fn main() {
    // Direct WebView2 to use the low-power integrated adapter and throttle occluded/minimized windows
    let low_power_args = "--gpu-preference=low-power --enable-features=CalculateNativeWinOcclusion";
    match std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") {
        Ok(existing) => {
            if !existing.contains("--gpu-preference") {
                std::env::set_var(
                    "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
                    format!("{} {}", existing, low_power_args),
                );
            }
        }
        Err(_) => {
            std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", low_power_args);
        }
    }

    niyantrak_lib::run();
}

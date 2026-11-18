import { Injectable } from '@angular/core';
import { invoke } from '@tauri-apps/api/core';

export interface FanCurvePoint {
  temp: number;
  level: number;
}

export interface SmartFanConfig {
  enabled: boolean;
  points: FanCurvePoint[];
  skin_points: FanCurvePoint[];
  use_core_curve: boolean;
  use_skin_curve: boolean;
  use_gpu_temp: boolean;
  instant_spool_temp: number;
  average_poll_size: number;
  cooldown_secs: number;
  advanced: boolean;
  /** Power-lead curve: CPU package watts → fan level. Points reuse `temp` as watts. */
  use_power_curve: boolean;
  power_points: FanCurvePoint[];
  /** Averaging window (s) for the general wattage trend. */
  power_avg_secs: number;
  /** Raw watts that bypass the average and spool immediately. */
  power_instant_watts: number;
}

export interface RyzenAdjResponse {
  success: boolean;
  message: string;
  data?: {
    stapm_limit?: number;
    stapm_value?: number;
    fast_limit?: number;
    fast_value?: number;
    slow_limit?: number;
    slow_value?: number;
    stapm_time?: number;
    slow_time?: number;
    tctl_limit?: number;
    tctl_value?: number;
    apu_skin_limit?: number;
    apu_skin_value?: number;
    dgpu_skin_limit?: number;
    dgpu_skin_value?: number;
    dgpu_brand?: string;
    cpu_name?: string;
    is_intel?: boolean;
    gpu?: {
      available?: boolean;
      name?: string;
      temperature_c?: number;
      hotspot_c?: number | null;
      power_w?: number;
      core_clock_mhz?: number;
      memory_clock_mhz?: number;
      gpu_util_pct?: number;
      mem_util_pct?: number;
      clock_locked?: boolean;
      locked_max_mhz?: number | null;
      message?: string;
    };
    stdout?: string;
    stderr?: string;
    smart_fan_enabled?: boolean;
    smart_fan_active_level?: number;
    smart_fan_decision_temp?: number;
    smart_fan_is_instant?: boolean;
    /** Input that set the fan level: core | skin | power | safety | manual */
    smart_fan_source?: string;
    smart_fan_power_watts?: number;
    smart_fan_power_avg_watts?: number;
    smart_fan_power_instant?: boolean;
    smart_fan_power_level?: number;
  };
}

@Injectable({
  providedIn: 'root'
})
export class RyzenService {

  async setMode(mode: 'performance' | 'balanced' | 'silent' | 'bed'): Promise<RyzenAdjResponse> {
    try {
      const res = await invoke<RyzenAdjResponse>('set_cpu_mode', { mode });
      console.log('[RyzenService] setMode response:', res);
      return res;
    } catch (err) {
      console.error('[RyzenService] Failed to set CPU mode:', err);
      return {
        success: false,
        message: String(err)
      };
    }
  }

  async setTdp(value: number, tempLimit?: number, skinTempLimit?: number): Promise<RyzenAdjResponse> {
    try {
      const res = await invoke<RyzenAdjResponse>('set_cpu_tdp', { value, tempLimit, skinTempLimit });
      console.log('[RyzenService] setTdp response:', res);
      return res;
    } catch (err) {
      console.error('[RyzenService] Failed to set CPU TDP Limit:', err);
      return {
        success: false,
        message: String(err)
      };
    }
  }

  async saveCustomPresets(presets: string): Promise<string> {
    try {
      return await invoke<string>('save_custom_presets', { presets });
    } catch (err) {
      console.error('[RyzenService] Failed to save presets:', err);
      throw err;
    }
  }

  async loadCustomPresets(): Promise<string> {
    try {
      return await invoke<string>('load_custom_presets');
    } catch (err) {
      console.error('[RyzenService] Failed to load presets:', err);
      throw err;
    }
  }

  latestLimits: any = null;

  async getStatus(): Promise<RyzenAdjResponse> {
    try {
      const res = await invoke<RyzenAdjResponse>('get_cpu_status');
      if (res.success && res.data) {
        this.latestLimits = res.data;
      }
      return res;
    } catch (err) {
      console.error('[RyzenService] Failed to get CPU status:', err);
      return {
        success: false,
        message: String(err)
      };
    }
  }

  async startCpuStress(): Promise<boolean> {
    try {
      return await invoke<boolean>('start_cpu_stress');
    } catch (err) {
      console.error('[RyzenService] Failed to start CPU Stress Test:', err);
      return false;
    }
  }

  async stopCpuStress(): Promise<boolean> {
    try {
      return await invoke<boolean>('stop_cpu_stress');
    } catch (err) {
      console.error('[RyzenService] Failed to stop CPU Stress Test:', err);
      return false;
    }
  }

  async getStressStatus(): Promise<boolean> {
    try {
      return await invoke<boolean>('get_stress_status');
    } catch (err) {
      console.error('[RyzenService] Failed to query CPU Stress status:', err);
      return false;
    }
  }

  async setSmartFanConfig(config: SmartFanConfig): Promise<void> {
    try {
      await invoke('set_smart_fan_config', { config });
    } catch (err) {
      console.error('[RyzenService] Failed to set Smart Fan Config:', err);
      throw err;
    }
  }

  async getSmartFanConfig(): Promise<SmartFanConfig> {
    try {
      return await invoke<SmartFanConfig>('get_smart_fan_config');
    } catch (err) {
      console.error('[RyzenService] Failed to get Smart Fan Config:', err);
      throw err;
    }
  }

  async saveFanCurves(curves: string): Promise<string> {
    try {
      return await invoke<string>('save_fan_curves', { curves });
    } catch (err) {
      console.error('[RyzenService] Failed to save fan curves:', err);
      throw err;
    }
  }

  async loadFanCurves(): Promise<string> {
    try {
      return await invoke<string>('load_fan_curves');
    } catch (err) {
      console.error('[RyzenService] Failed to load fan curves:', err);
      throw err;
    }
  }
}

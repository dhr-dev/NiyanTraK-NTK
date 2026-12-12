import { Injectable } from '@angular/core';
import { invoke } from '@tauri-apps/api/core';

export interface FanCurvePoint {
  temp: number;
  level: number;
}

export interface SmartFanConfig {
  enabled: boolean;
  points: FanCurvePoint[];
  instant_spool_temp: number;
  average_poll_size: number;
  cooldown_secs: number;
  advanced: boolean;
}

export interface RyzenAdjResponse {
  success: boolean;
  message: string;
  data?: {
    stapm_limit?: number | null;
    stapm_value?: number | null;
    fast_limit?: number | null;
    fast_value?: number | null;
    slow_limit?: number | null;
    slow_value?: number | null;
    stapm_time?: number | null;
    slow_time?: number | null;
    tctl_limit?: number | null;
    tctl_value?: number | null;
    apu_skin_limit?: number | null;
    apu_skin_value?: number | null;
    dgpu_skin_limit?: number | null;
    dgpu_skin_value?: number | null;
    dgpu_brand?: string;
    cpu_name?: string;
    stdout?: string;
    stderr?: string;
    smart_fan_enabled?: boolean;
    smart_fan_active_level?: number;
    telemetry_available?: boolean;
    cpu_temperature_available?: boolean;
    power_tuning_supported?: boolean;
    stapm_bios_controlled?: boolean;
    ryzen_smu_module_version?: string;
    cpu_code_name?: number;
    pm_table_version?: number;
    smart_fan_decision_temp?: number;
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

  async setTdp(value: number, tempLimit?: number): Promise<RyzenAdjResponse> {
    try {
      const res = await invoke<RyzenAdjResponse>('set_cpu_tdp', { value, tempLimit });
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

  async startCpuStress(durationSecs: number, intensity: string): Promise<boolean> {
    try {
      return await invoke<boolean>('start_cpu_stress', { durationSecs, intensity });
    } catch (err) {
      console.error('[RyzenService] Failed to start CPU Stress Test:', err);
      throw err;
    }
  }

  async stopCpuStress(): Promise<boolean> {
    try {
      return await invoke<boolean>('stop_cpu_stress');
    } catch (err) {
      console.error('[RyzenService] Failed to stop CPU Stress Test:', err);
      throw err;
    }
  }

  async getStressStatus(): Promise<boolean> {
    try {
      return await invoke<boolean>('get_stress_status');
    } catch (err) {
      console.error('[RyzenService] Failed to query CPU Stress status:', err);
      throw err;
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
}

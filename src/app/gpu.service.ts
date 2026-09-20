import { Injectable } from '@angular/core';
import { invoke } from '@tauri-apps/api/core';

export interface GpuTelemetry {
  available: boolean;
  name: string;
  temperature_c: number;
  hotspot_c?: number | null;
  power_w: number;
  core_clock_mhz: number;
  memory_clock_mhz: number;
  gpu_util_pct: number;
  mem_util_pct: number;
  clock_locked: boolean;
  locked_max_mhz?: number | null;
  message: string;
}

export interface GpuCommandResponse {
  success: boolean;
  message: string;
  data?: GpuTelemetry | null;
}

export const DEFAULT_GPU_TELEMETRY: GpuTelemetry = {
  available: false,
  name: '',
  temperature_c: 0,
  hotspot_c: null,
  power_w: 0,
  core_clock_mhz: 0,
  memory_clock_mhz: 0,
  gpu_util_pct: 0,
  mem_util_pct: 0,
  clock_locked: false,
  locked_max_mhz: null,
  message: 'No NVIDIA GPU detected.'
};

@Injectable({
  providedIn: 'root'
})
export class GpuService {
  latestTelemetry: GpuTelemetry = { ...DEFAULT_GPU_TELEMETRY };

  async getTelemetry(): Promise<GpuTelemetry> {
    try {
      const res = await invoke<GpuTelemetry>('get_gpu_telemetry');
      this.latestTelemetry = res;
      return res;
    } catch (err) {
      console.error('[GpuService] Failed to get GPU telemetry:', err);
      this.latestTelemetry = {
        ...DEFAULT_GPU_TELEMETRY,
        message: String(err)
      };
      return this.latestTelemetry;
    }
  }

  async setClockLimit(maxMhz: number): Promise<GpuCommandResponse> {
    try {
      const res = await invoke<GpuCommandResponse>('set_gpu_clock_limit', { maxMhz });
      if (res.data) {
        this.latestTelemetry = res.data;
      }
      return res;
    } catch (err) {
      console.error('[GpuService] Failed to set GPU clock limit:', err);
      return { success: false, message: String(err) };
    }
  }

  async resetClockLimit(): Promise<GpuCommandResponse> {
    try {
      const res = await invoke<GpuCommandResponse>('reset_gpu_clock_limit');
      if (res.data) {
        this.latestTelemetry = res.data;
      }
      return res;
    } catch (err) {
      console.error('[GpuService] Failed to reset GPU clock limit:', err);
      return { success: false, message: String(err) };
    }
  }

  async setTgpMode(mode: 'min' | 'med' | 'max'): Promise<GpuCommandResponse> {
    try {
      const res = await invoke<GpuCommandResponse>('set_gpu_tgp_mode', { mode });
      if (res.data) {
        this.latestTelemetry = res.data;
      }
      return res;
    } catch (err) {
      console.error('[GpuService] Failed to set GPU TGP mode:', err);
      return { success: false, message: String(err) };
    }
  }
}

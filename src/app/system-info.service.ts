import { Injectable } from '@angular/core';
import { invoke } from '@tauri-apps/api/core';

export interface SystemHardwareInfo {
  manufacturer: string;
  model: string;
  isHp: boolean;
  cpuVendor: string;
  isIntel: boolean;
  isAmd: boolean;
  cpuName: string;
}

@Injectable({
  providedIn: 'root'
})
export class SystemInfoService {
  private infoCache: SystemHardwareInfo | null = null;

  async getSystemInfo(): Promise<SystemHardwareInfo> {
    if (this.infoCache) {
      return this.infoCache;
    }
    try {
      const info = await invoke<SystemHardwareInfo>('get_system_info');
      this.infoCache = info;
      return info;
    } catch (err) {
      console.error('[SystemInfoService] Failed to query system hardware info:', err);
      const fallback: SystemHardwareInfo = {
        manufacturer: 'UNKNOWN',
        model: 'UNKNOWN',
        isHp: true,
        cpuVendor: 'UNKNOWN',
        isIntel: false,
        isAmd: true,
        cpuName: 'Processor'
      };
      return fallback;
    }
  }
}

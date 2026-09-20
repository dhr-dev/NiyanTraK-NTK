import { Injectable, inject } from '@angular/core';
import { invoke } from '@tauri-apps/api/core';
import { RyzenService, SmartFanConfig, FanCurvePoint } from './ryzen.service';

import defaultFanCurveConfig from './config/default-fan-curve.json';

export interface SavedCurveSlot {
  name: string;
  type: 'core' | 'skin';
  points: FanCurvePoint[];
}

@Injectable({
  providedIn: 'root'
})
export class FanCurveService {
  private ryzenService = inject(RyzenService);

  private readonly STORAGE_KEY = 'niyantrak_autofan_config';

  private defaultPoints: FanCurvePoint[] = defaultFanCurveConfig.default_points;
  private defaultSkinPoints: FanCurvePoint[] = defaultFanCurveConfig.default_skin_points;

  config: SmartFanConfig = {
    enabled: defaultFanCurveConfig.default_params.enabled,
    points: [...this.defaultPoints.map(p => ({ ...p }))],
    skin_points: [...this.defaultSkinPoints.map(p => ({ ...p }))],
    use_core_curve: defaultFanCurveConfig.default_params.use_core_curve,
    use_skin_curve: defaultFanCurveConfig.default_params.use_skin_curve,
    use_gpu_temp: defaultFanCurveConfig.default_params.use_gpu_temp ?? false,
    instant_spool_temp: defaultFanCurveConfig.default_params.instant_spool_temp,
    average_poll_size: defaultFanCurveConfig.default_params.average_poll_size,
    cooldown_secs: defaultFanCurveConfig.default_params.cooldown_secs,
    advanced: defaultFanCurveConfig.default_params.advanced
  };

  // Up to 4 saved curve slots per type, stored in fan_curves.json
  savedCurves: { core: SavedCurveSlot[]; skin: SavedCurveSlot[] } = {
    core: [],
    skin: []
  };

  constructor() {
    this.loadFromStorage();
    this.loadSavedCurves();
  }

  async loadFromStorage() {
    try {
      const config = await invoke<any>('get_app_config');
      if (config && config.smartFanConfig) {
        const parsed = config.smartFanConfig;
        this.config = {
          enabled: parsed.enabled ?? false,
          points: parsed.points || [...this.defaultPoints.map(p => ({ ...p }))],
          skin_points: parsed.skin_points || [...this.defaultSkinPoints.map(p => ({ ...p }))],
          use_core_curve: parsed.use_core_curve ?? true,
          use_skin_curve: parsed.use_skin_curve ?? false,
          use_gpu_temp: parsed.use_gpu_temp ?? false,
          instant_spool_temp: parsed.instant_spool_temp ?? 85,
          average_poll_size: parsed.average_poll_size ?? 3,
          cooldown_secs: parsed.cooldown_secs ?? 10,
          advanced: parsed.advanced ?? false
        };
      }
    } catch (e) {
      console.error('[FanCurveService] Failed to load config from backend:', e);
    }
  }

  async saveConfig(config: SmartFanConfig): Promise<void> {
    this.config = {
      ...config,
      points: [...config.points.map(p => ({ ...p }))],
      skin_points: [...config.skin_points.map(p => ({ ...p }))]
    };
    try {
      const currentConfig = await invoke<any>('get_app_config');
      const mergedConfig = {
        ...currentConfig,
        smartFanConfig: this.config
      };
      await invoke('save_app_config', { config: mergedConfig });
    } catch (e) {
      console.error('[FanCurveService] Failed to save/sync config:', e);
      throw e;
    }
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this.config.enabled = enabled;
    await this.saveConfig(this.config);
  }

  async syncWithBackend(): Promise<void> {
    try {
      await this.loadFromStorage();
      await this.ryzenService.setSmartFanConfig(this.config);
    } catch (e) {
      console.error('[FanCurveService] Failed to sync config with backend:', e);
    }
  }

  getDefaultPoints(): FanCurvePoint[] {
    return [...this.defaultPoints.map(p => ({ ...p }))];
  }

  getDefaultSkinPoints(): FanCurvePoint[] {
    return [...this.defaultSkinPoints.map(p => ({ ...p }))];
  }

  // ── Saved Curve Slot Management ──

  async loadSavedCurves(): Promise<void> {
    try {
      const raw = await this.ryzenService.loadFanCurves();
      const parsed = JSON.parse(raw || '{}');
      this.savedCurves = {
        core: Array.isArray(parsed.core) ? parsed.core.slice(0, 4) : [],
        skin: Array.isArray(parsed.skin) ? parsed.skin.slice(0, 4) : []
      };
    } catch (e) {
      console.error('[FanCurveService] Failed to load saved curves:', e);
    }
  }

  async persistSavedCurves(): Promise<void> {
    try {
      await this.ryzenService.saveFanCurves(JSON.stringify(this.savedCurves));
    } catch (e) {
      console.error('[FanCurveService] Failed to persist saved curves:', e);
      throw e;
    }
  }

  async saveCoreCurveSlot(name: string, points: FanCurvePoint[]): Promise<void> {
    const existing = this.savedCurves.core.findIndex(s => s.name === name);
    const slot: SavedCurveSlot = { name, type: 'core', points: points.map(p => ({ ...p })) };
    if (existing !== -1) {
      this.savedCurves.core[existing] = slot;
    } else {
      if (this.savedCurves.core.length >= 4) {
        this.savedCurves.core.shift(); // drop oldest if at limit
      }
      this.savedCurves.core.push(slot);
    }
    await this.persistSavedCurves();
  }

  async saveSkinCurveSlot(name: string, points: FanCurvePoint[]): Promise<void> {
    const existing = this.savedCurves.skin.findIndex(s => s.name === name);
    const slot: SavedCurveSlot = { name, type: 'skin', points: points.map(p => ({ ...p })) };
    if (existing !== -1) {
      this.savedCurves.skin[existing] = slot;
    } else {
      if (this.savedCurves.skin.length >= 4) {
        this.savedCurves.skin.shift();
      }
      this.savedCurves.skin.push(slot);
    }
    await this.persistSavedCurves();
  }

  async deleteCurveSlot(type: 'core' | 'skin', name: string): Promise<void> {
    this.savedCurves[type] = this.savedCurves[type].filter(s => s.name !== name);
    await this.persistSavedCurves();
  }
}

import { Injectable, inject } from '@angular/core';
import { invoke } from '@tauri-apps/api/core';
import { RyzenService, SmartFanConfig, FanCurvePoint } from './ryzen.service';

import defaultFanCurveConfig from './config/default-fan-curve.json';

export type CurveType = 'core' | 'skin' | 'power';

export interface SavedCurveSlot {
  name: string;
  type: CurveType;
  points: FanCurvePoint[];
}

export interface CurveLimits {
  /** X-axis range (°C for temperature curves, W for the power curve). */
  min: number;
  max: number;
  minPoints: number;
  maxPoints: number;
}

/** Axis range and point-count limits per curve; shared by the editor and the save path. */
export const CURVE_LIMITS: Record<CurveType, CurveLimits> = {
  core: { min: 30, max: 100, minPoints: 3, maxPoints: 10 },
  skin: { min: 35, max: 65, minPoints: 3, maxPoints: 10 },
  power: { min: 5, max: 60, minPoints: 3, maxPoints: 6 },
};

const DEFAULT_PARAMS = defaultFanCurveConfig.default_params;

/** Slider ranges for the scalar settings; values are clamped to these before saving. */
export const PARAM_LIMITS = {
  cooldown_secs: { min: 5, max: 30, def: DEFAULT_PARAMS.cooldown_secs },
  instant_spool_temp: { min: 70, max: 95, def: DEFAULT_PARAMS.instant_spool_temp },
  average_poll_size: { min: 1, max: 10, def: DEFAULT_PARAMS.average_poll_size },
  power_avg_secs: { min: 3, max: 30, def: DEFAULT_PARAMS.power_avg_secs },
  power_instant_watts: { min: 20, max: 60, def: DEFAULT_PARAMS.power_instant_watts },
} as const;

type ParamKey = keyof typeof PARAM_LIMITS;

/** Number from a form value; null for empty / non-numeric input (a cleared number box gives null). */
export function toFiniteNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

@Injectable({
  providedIn: 'root'
})
export class FanCurveService {
  /** Power curve stays small and readable: 3–6 key points. */
  static readonly MAX_POWER_POINTS = CURVE_LIMITS.power.maxPoints;
  static readonly MIN_POWER_POINTS = CURVE_LIMITS.power.minPoints;
  private ryzenService = inject(RyzenService);

  private readonly STORAGE_KEY = 'niyantrak_autofan_config';

  private defaultPoints: FanCurvePoint[] = defaultFanCurveConfig.default_points;
  private defaultSkinPoints: FanCurvePoint[] = defaultFanCurveConfig.default_skin_points;
  private defaultPowerPoints: FanCurvePoint[] = defaultFanCurveConfig.default_power_points;

  config: SmartFanConfig = {
    enabled: DEFAULT_PARAMS.enabled,
    points: [...this.defaultPoints.map(p => ({ ...p }))],
    skin_points: [...this.defaultSkinPoints.map(p => ({ ...p }))],
    use_core_curve: DEFAULT_PARAMS.use_core_curve,
    use_skin_curve: DEFAULT_PARAMS.use_skin_curve,
    use_gpu_temp: DEFAULT_PARAMS.use_gpu_temp ?? false,
    instant_spool_temp: DEFAULT_PARAMS.instant_spool_temp,
    average_poll_size: DEFAULT_PARAMS.average_poll_size,
    cooldown_secs: DEFAULT_PARAMS.cooldown_secs,
    advanced: DEFAULT_PARAMS.advanced,
    use_power_curve: DEFAULT_PARAMS.use_power_curve,
    power_points: [...this.defaultPowerPoints.map(p => ({ ...p }))],
    power_avg_secs: DEFAULT_PARAMS.power_avg_secs,
    power_instant_watts: DEFAULT_PARAMS.power_instant_watts
  };

  // Up to 4 saved curve slots per type, stored in fan_curves.json
  savedCurves: Record<CurveType, SavedCurveSlot[]> = {
    core: [],
    skin: [],
    power: []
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
        const loaded: SmartFanConfig = {
          enabled: parsed.enabled ?? false,
          points: parsed.points || [...this.defaultPoints.map(p => ({ ...p }))],
          skin_points: parsed.skin_points || [...this.defaultSkinPoints.map(p => ({ ...p }))],
          use_core_curve: parsed.use_core_curve ?? true,
          use_skin_curve: parsed.use_skin_curve ?? false,
          use_gpu_temp: parsed.use_gpu_temp ?? false,
          instant_spool_temp: parsed.instant_spool_temp ?? 85,
          average_poll_size: parsed.average_poll_size ?? 3,
          cooldown_secs: parsed.cooldown_secs ?? 10,
          advanced: false,
          use_power_curve: parsed.use_power_curve ?? DEFAULT_PARAMS.use_power_curve,
          // A stored curve with more points than allowed predates the 6-point limit: start fresh.
          power_points: parsed.power_points?.length && parsed.power_points.length <= CURVE_LIMITS.power.maxPoints
            ? parsed.power_points
            : [...this.defaultPowerPoints.map(p => ({ ...p }))],
          power_avg_secs: parsed.power_avg_secs ?? DEFAULT_PARAMS.power_avg_secs,
          power_instant_watts: parsed.power_instant_watts ?? DEFAULT_PARAMS.power_instant_watts
        };
        this.config = this.sanitizeConfig(loaded).config;
      }
    } catch (e) {
      console.error('[FanCurveService] Failed to load config from backend:', e);
    }
  }

  /** Deep copy of a config (point arrays are copied, not shared). */
  cloneConfig(config: SmartFanConfig = this.config): SmartFanConfig {
    return {
      ...config,
      points: config.points.map(p => ({ ...p })),
      skin_points: config.skin_points.map(p => ({ ...p })),
      power_points: (config.power_points ?? this.defaultPowerPoints).map(p => ({ ...p }))
    };
  }

  // ── Validation ──

  /**
   * Clean a curve's points: drop empty/non-numeric entries, clamp to the axis range and
   * fan-level range, sort, and force strictly increasing X values (a duplicate is nudged
   * one unit past its neighbour). Falls back to the defaults if too few points survive.
   */
  sanitizePoints(points: FanCurvePoint[] | null | undefined, type: CurveType, advanced: boolean): FanCurvePoint[] {
    const lim = CURVE_LIMITS[type];
    const minLvl = advanced ? 0 : 8;
    const cleaned: FanCurvePoint[] = [];
    for (const p of Array.isArray(points) ? points : []) {
      const x = toFiniteNumber(p?.temp);
      const lvlRaw = toFiniteNumber(p?.level);
      if (x === null || lvlRaw === null) continue;
      let level = clamp(Math.round(lvlRaw), minLvl, 39);
      if (level > 0 && level < 8) level = 8; // levels 1–7 are not valid fan steps
      cleaned.push({ temp: clamp(x, lim.min, lim.max), level });
    }
    cleaned.sort((a, b) => a.temp - b.temp);

    const out: FanCurvePoint[] = [];
    for (const p of cleaned) {
      const prev = out[out.length - 1];
      const temp = prev && p.temp <= prev.temp ? prev.temp + 1 : p.temp;
      if (temp > lim.max) continue;
      out.push({ temp, level: p.level });
    }

    if (out.length < lim.minPoints) return this.getDefaultCurve(type);
    return out.slice(0, lim.maxPoints);
  }

  /** Clamp every setting to its valid range. `changed` is true when anything had to be fixed. */
  sanitizeConfig(config: SmartFanConfig): { config: SmartFanConfig; changed: boolean } {
    // The 0 RPM / "disable safety limits" mode was removed: the backend floor is level 8.
    const advanced = false;
    const param = (key: ParamKey): number => {
      const lim = PARAM_LIMITS[key];
      const n = toFiniteNumber((config as any)[key]);
      return n === null ? lim.def : Math.round(clamp(n, lim.min, lim.max));
    };
    const next: SmartFanConfig = {
      ...config,
      enabled: !!config.enabled,
      advanced,
      use_core_curve: !!config.use_core_curve,
      use_skin_curve: !!config.use_skin_curve,
      use_gpu_temp: !!config.use_gpu_temp,
      use_power_curve: !!config.use_power_curve,
      cooldown_secs: param('cooldown_secs'),
      instant_spool_temp: param('instant_spool_temp'),
      average_poll_size: param('average_poll_size'),
      power_avg_secs: param('power_avg_secs'),
      power_instant_watts: param('power_instant_watts'),
      points: this.sanitizePoints(config.points, 'core', advanced),
      skin_points: this.sanitizePoints(config.skin_points, 'skin', advanced),
      power_points: this.sanitizePoints(config.power_points, 'power', advanced)
    };
    // At least one temperature curve must stay active (power only ever raises the floor).
    if (!next.use_core_curve && !next.use_skin_curve) next.use_core_curve = true;
    return { config: next, changed: JSON.stringify(next) !== JSON.stringify(config) };
  }

  async saveConfig(config: SmartFanConfig): Promise<void> {
    this.config = this.cloneConfig(this.sanitizeConfig(config).config);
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

  getDefaultPowerPoints(): FanCurvePoint[] {
    return [...this.defaultPowerPoints.map(p => ({ ...p }))];
  }

  getDefaultCurve(type: CurveType): FanCurvePoint[] {
    if (type === 'skin') return this.getDefaultSkinPoints();
    if (type === 'power') return this.getDefaultPowerPoints();
    return this.getDefaultPoints();
  }

  // ── Saved Curve Slot Management ──

  async loadSavedCurves(): Promise<void> {
    try {
      const raw = await this.ryzenService.loadFanCurves();
      const parsed = JSON.parse(raw || '{}');
      this.savedCurves = {
        core: Array.isArray(parsed.core) ? parsed.core.slice(0, 4) : [],
        skin: Array.isArray(parsed.skin) ? parsed.skin.slice(0, 4) : [],
        power: Array.isArray(parsed.power) ? parsed.power.slice(0, 4) : []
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

  /** Save (or overwrite by name) a named curve slot; keeps at most 4 per type. */
  async saveCurveSlot(type: CurveType, name: string, points: FanCurvePoint[]): Promise<void> {
    const list = this.savedCurves[type];
    // Structural cleanup only; the fan-level floor is applied when the slot is used.
    const slot: SavedCurveSlot = { name, type, points: this.sanitizePoints(points, type, true) };
    const existing = list.findIndex(s => s.name === name);
    if (existing !== -1) {
      list[existing] = slot;
    } else {
      if (list.length >= 4) {
        list.shift(); // drop oldest if at limit
      }
      list.push(slot);
    }
    await this.persistSavedCurves();
  }

  saveCoreCurveSlot(name: string, points: FanCurvePoint[]): Promise<void> {
    return this.saveCurveSlot('core', name, points);
  }

  saveSkinCurveSlot(name: string, points: FanCurvePoint[]): Promise<void> {
    return this.saveCurveSlot('skin', name, points);
  }

  savePowerCurveSlot(name: string, points: FanCurvePoint[]): Promise<void> {
    return this.saveCurveSlot('power', name, points);
  }

  async deleteCurveSlot(type: CurveType, name: string): Promise<void> {
    this.savedCurves[type] = this.savedCurves[type].filter(s => s.name !== name);
    await this.persistSavedCurves();
  }
}

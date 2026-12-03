/** Graphics quality presets (Settings → Graphics). */
export type QualityName = 'low' | 'medium' | 'high' | 'ultra';

export interface QualityPreset {
	pixelRatioCap: number;
	antialias: boolean;
	shadows: boolean;
	shadowMapSize: number;
	/** Multiplier on particle counts. */
	particles: number;
	/** Weather particle count. */
	weatherParticles: number;
	/** Max texture size models are downscaled to on load (0 = keep). */
	maxTextureSize: number;
	/** Use the full skeletal clip set; low uses idle + procedural motion only. */
	skeletalAnimation: boolean;
	/** Bytes of decoded models kept in the LRU cache. */
	modelCacheBytes: number;
	/** Frame-rate cap (battery saving). */
	fpsCap: number;
	/** Glow post-processing on bright effects. */
	bloom: boolean;
}

export const QUALITY: Record<QualityName, QualityPreset> = {
	low: { pixelRatioCap: 1, antialias: false, shadows: false, shadowMapSize: 512, particles: 0.3, weatherParticles: 300, maxTextureSize: 512, skeletalAnimation: false, modelCacheBytes: 48 << 20, fpsCap: 30, bloom: false },
	medium: { pixelRatioCap: 1.5, antialias: false, shadows: true, shadowMapSize: 1024, particles: 0.6, weatherParticles: 800, maxTextureSize: 1024, skeletalAnimation: true, modelCacheBytes: 96 << 20, fpsCap: 60, bloom: false },
	high: { pixelRatioCap: 2, antialias: true, shadows: true, shadowMapSize: 2048, particles: 1, weatherParticles: 1500, maxTextureSize: 2048, skeletalAnimation: true, modelCacheBytes: 160 << 20, fpsCap: 60, bloom: true },
	ultra: { pixelRatioCap: 3, antialias: true, shadows: true, shadowMapSize: 4096, particles: 1.6, weatherParticles: 3000, maxTextureSize: 0, skeletalAnimation: true, modelCacheBytes: 256 << 20, fpsCap: 120, bloom: true },
};

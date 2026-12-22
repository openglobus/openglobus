#define SHADOW_METHOD_HARD 0
#define SHADOW_METHOD_PCF 1
#define SHADOW_METHOD_PCF_DISK 2

// Set by ShadowManager.method.
#ifndef SHADOW_METHOD
#define SHADOW_METHOD SHADOW_METHOD_PCF
#endif


//================================
// PCF/Hard shadow map parameters
//================================


//
// How far the shadow fades in on surfaces the light grazes.
// The larger, the wider the range of angles (ndotl).
//
#ifndef SHADOW_MAP_GRAZING_NDOTL
#define SHADOW_MAP_GRAZING_NDOTL 0.6 //0.03
#endif

#ifndef SHADOW_MAP_INTENSITY_DEFINED
#define SHADOW_MAP_INTENSITY_DEFINED
const float SHADOW_MAP_INTENSITY = 0.9;
#endif

#ifndef SHADOW_MAP_PCF
#define SHADOW_MAP_PCF 5
#endif

#ifndef SHADOW_MAP_DISK_SAMPLES
#define SHADOW_MAP_DISK_SAMPLES 16
#endif

#ifndef SHADOW_MAP_DISK_RADIUS
#define SHADOW_MAP_DISK_RADIUS 2.0
#endif

// Adds depth bias as the surface turns away from the light, counted in shadow map
// texels: one texel covers more range with distance, and so does the error it hides.
#ifndef SHADOW_MAP_SLOPE_DEPTH_BIAS
#define SHADOW_MAP_SLOPE_DEPTH_BIAS 1.0
#endif

// Limits the slope-dependent depth bias, in shadow map texels.
#ifndef SHADOW_MAP_MAX_SLOPE_DEPTH_BIAS
#define SHADOW_MAP_MAX_SLOPE_DEPTH_BIAS 4.0
#endif

// Offsets the sampled point along the receiver normal by this many shadow map texels,
// on top of DepthCamera.normalBias.
#ifndef SHADOW_MAP_NORMAL_TEXEL_BIAS
#define SHADOW_MAP_NORMAL_TEXEL_BIAS 1.5
#endif

// Floor of the PCF comparison band, in meters, for surfaces facing the light head on,
// where the depth derivative is near zero.
#ifndef SHADOW_MAP_MIN_TRANSITION
#define SHADOW_MAP_MIN_TRANSITION 0.05
#endif

// The same floor for cascades, counted in cascade texels: a far cascade covers kilometers
// per texel and needs a band to match, a near one does not.
#ifndef SHADOW_MAP_MIN_TRANSITION_TEXELS
#define SHADOW_MAP_MIN_TRANSITION_TEXELS 0.5
#endif

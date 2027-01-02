// R = ambient occlusion, G = roughness, B = metallic
#ifdef USE_BATCH
in vec3 materialProperties;
#else
uniform vec3 materialProperties;
#endif

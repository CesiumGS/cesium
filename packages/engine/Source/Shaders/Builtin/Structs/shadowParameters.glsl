struct czm_shadowParameters
{
#ifdef USE_CUBE_MAP_SHADOW
    vec3 texCoords;
#else
    vec2 texCoords;
#endif

    float depthBias;
    float depth;
#ifdef USE_SOFT_SHADOWS
    vec2 depthGradient;
#endif
    float nDotL;
    vec2 texelStepSize;
    float normalShadingSmooth;
    float darkness;
};

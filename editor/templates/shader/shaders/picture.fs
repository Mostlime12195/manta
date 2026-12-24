#version 330

// Runs for every pixel. Shaders are written as for raylib on a computer:
// Manta translates them for the browser.

uniform float time;     // seconds
uniform vec2 size;      // of the window, in pixels
uniform vec2 mouse;     // in pixels, from the top left

out vec4 finalColor;

// A distance to a circle that the others melt into
float blob(vec2 p, vec2 center, float radius)
{
    return radius*radius/dot(p - center, p - center);
}

void main()
{
    vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
    float unit = size.y/2;

    float sum = blob(p, mouse, 0.25*unit);
    for (int i = 0; i < 6; i++)
    {
        float a = time*(0.3 + 0.1*i) + i*1.7;
        sum += blob(p, size/2 + vec2(cos(a)*1.3, sin(a*1.4)*0.7)*unit, 0.24*unit);
    }

    vec3 color = mix(vec3(0.06, 0.07, 0.13), vec3(0.16, 0.12, 0.35), p.y/size.y);
    vec3 inside = 0.55 + 0.45*cos(sum*0.9 + time*0.4 + vec3(0, 2, 4));
    color = mix(color, inside, smoothstep(0.95, 1.05, sum));
    color += 0.25*vec3(0.5, 0.6, 1)*smoothstep(0.5, 1, sum)*(1 - smoothstep(0.95, 1.05, sum));

    finalColor = vec4(color, 1);
}

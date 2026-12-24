// A place to try out fragment shaders. Change shaders/picture.fs and run again.

#include "raylib.h"

int main(void)
{
    SetConfigFlags(FLAG_WINDOW_RESIZABLE);
    InitWindow(800, 450, "Shader");
    SetTargetFPS(60);

    // The first one is the vertex shader. 0 is raylib's own
    Shader shader = LoadShader(0, "shaders/picture.fs");
    int timeLocation = GetShaderLocation(shader, "time");
    int sizeLocation = GetShaderLocation(shader, "size");
    int mouseLocation = GetShaderLocation(shader, "mouse");

    while (!WindowShouldClose())
    {
        float time = (float)GetTime();
        Vector2 size = { (float)GetScreenWidth(), (float)GetScreenHeight() };
        Vector2 mouse = GetMousePosition();
        SetShaderValue(shader, timeLocation, &time, SHADER_UNIFORM_FLOAT);
        SetShaderValue(shader, sizeLocation, &size, SHADER_UNIFORM_VEC2);
        SetShaderValue(shader, mouseLocation, &mouse, SHADER_UNIFORM_VEC2);

        BeginDrawing();
        BeginShaderMode(shader);
        DrawRectangle(0, 0, GetScreenWidth(), GetScreenHeight(), WHITE);
        EndShaderMode();
        DrawFPS(10, 10);
        EndDrawing();
    }

    UnloadShader(shader);
    CloseWindow();
    return 0;
}

// Buttons and sliders with raygui, which comes with Manta.

#include "raylib.h"

#define RAYGUI_IMPLEMENTATION
#include "raygui.h"

#include "raymath.h"

int main(void)
{
    SetConfigFlags(FLAG_MSAA_4X_HINT);
    InitWindow(800, 450, "Curves");
    SetTargetFPS(60);

    float a = 3, b = 4, phase = 0, thickness = 3;
    Color color = { 37, 99, 235, 255 };
    bool animate = true, dots = false;

    while (!WindowShouldClose())
    {
        if (animate) phase = Wrap(phase + GetFrameTime()*0.6f, 0, 2*PI);

        BeginDrawing();
        ClearBackground(RAYWHITE);

        Vector2 middle = { 285, 225 };
        Vector2 before = { 0 };
        for (int i = 0; i <= 720; i++)
        {
            float t = i*2*PI/720;
            Vector2 point = { middle.x + 190*sinf(a*t + phase), middle.y + 190*sinf(b*t) };
            if (dots) { if (i%6 == 0) DrawCircleV(point, thickness, color); }
            else if (i > 0) DrawLineEx(before, point, thickness, color);
            before = point;
        }

        GuiGroupBox((Rectangle){ 540, 20, 240, 410 }, "Settings");
        GuiSliderBar((Rectangle){ 600, 40, 130, 20 }, "Across", TextFormat("%.0f", a), &a, 1, 12);
        GuiSliderBar((Rectangle){ 600, 70, 130, 20 }, "Down", TextFormat("%.0f", b), &b, 1, 12);
        a = roundf(a);
        b = roundf(b);
        GuiSliderBar((Rectangle){ 600, 100, 130, 20 }, "Phase", TextFormat("%.2f", phase), &phase, 0, 2*PI);
        GuiSliderBar((Rectangle){ 600, 130, 130, 20 }, "Width", TextFormat("%.1f", thickness), &thickness, 1, 10);
        GuiCheckBox((Rectangle){ 600, 162, 20, 20 }, "Animate", &animate);
        GuiCheckBox((Rectangle){ 690, 162, 20, 20 }, "Dots", &dots);
        GuiColorPicker((Rectangle){ 560, 200, 170, 170 }, NULL, &color);
        if (GuiButton((Rectangle){ 560, 385, 200, 30 }, "#77#Surprise me"))
        {
            a = (float)GetRandomValue(1, 12);
            b = (float)GetRandomValue(1, 12);
            color = ColorFromHSV((float)GetRandomValue(0, 359), 0.8f, 0.85f);
        }
        EndDrawing();
    }

    CloseWindow();
    return 0;
}

#include "raylib.h"

int main(void)
{
    InitWindow(800, 450, "My game");
    SetTargetFPS(60);

    Vector2 ball = { 400, 225 };

    while (!WindowShouldClose())
    {
        // Update
        float speed = 300*GetFrameTime();
        if (IsKeyDown(KEY_RIGHT)) ball.x += speed;
        if (IsKeyDown(KEY_LEFT)) ball.x -= speed;
        if (IsKeyDown(KEY_DOWN)) ball.y += speed;
        if (IsKeyDown(KEY_UP)) ball.y -= speed;

        // Draw
        BeginDrawing();
        ClearBackground(RAYWHITE);
        DrawText("Move the ball with the arrow keys", 20, 20, 20, DARKGRAY);
        DrawCircleV(ball, 40, MAROON);
        EndDrawing();
    }

    CloseWindow();
    return 0;
}

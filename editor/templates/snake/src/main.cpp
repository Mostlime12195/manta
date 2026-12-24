// Snake, in C++ with classes and the standard library.

#include "raylib.h"
#include "snake.hpp"
#include <map>
#include <string>

constexpr int columns = 25;
constexpr int rows = 14;
constexpr int cellSize = 32;

static Cell randomCell(const Snake &snake)
{
    Cell cell;
    do cell = { GetRandomValue(0, columns - 1), GetRandomValue(0, rows - 1) };
    while (snake.covers(cell));
    return cell;
}

int main()
{
    InitWindow(columns*cellSize, rows*cellSize, "Snake");
    SetTargetFPS(60);

    const std::map<int, Cell> keys = {
        { KEY_RIGHT, { 1, 0 } }, { KEY_LEFT, { -1, 0 } }, { KEY_DOWN, { 0, 1 } }, { KEY_UP, { 0, -1 } },
        { KEY_D, { 1, 0 } }, { KEY_A, { -1, 0 } }, { KEY_S, { 0, 1 } }, { KEY_W, { 0, -1 } },
    };

    Snake snake(columns, rows);
    Cell apple = randomCell(snake);
    int score = 0;
    bool over = false;
    float timer = 0;

    while (!WindowShouldClose())
    {
        for (const auto &[key, direction] : keys)
        {
            if (IsKeyPressed(key)) snake.turn(direction);
        }

        timer += GetFrameTime();
        const float pause = 0.14f - 0.002f*static_cast<float>(score < 40? score : 40);
        if (!over && timer > pause)
        {
            timer = 0;
            over = !snake.step();
            if (snake.head() == apple)
            {
                snake.grow();
                score++;
                apple = randomCell(snake);
            }
        }
        if (over && IsKeyPressed(KEY_ENTER))
        {
            snake = Snake(columns, rows);
            score = 0;
            over = false;
        }

        BeginDrawing();
        ClearBackground({ 24, 32, 38, 255 });
        for (int y = 0; y < rows; y++)
        {
            for (int x = y%2; x < columns; x += 2) DrawRectangle(x*cellSize, y*cellSize, cellSize, cellSize, { 28, 38, 45, 255 });
        }

        DrawCircle(apple.x*cellSize + cellSize/2, apple.y*cellSize + cellSize/2, 11, { 235, 87, 87, 255 });
        int i = 0;
        for (const Cell &cell : snake.cells())
        {
            const auto shade = static_cast<unsigned char>(i < 20? 200 - i*4 : 120);
            Rectangle box = { cell.x*cellSize + 2.0f, cell.y*cellSize + 2.0f, cellSize - 4.0f, cellSize - 4.0f };
            DrawRectangleRounded(box, 0.4f, 4, over? GRAY : Color{ 70, shade, 110, 255 });
            i++;
        }

        const std::string text = "Score " + std::to_string(score);
        DrawText(text.c_str(), 14, 12, 20, RAYWHITE);
        if (over)
        {
            const char *message = "Ouch. Press Enter to play again.";
            DrawText(message, GetScreenWidth()/2 - MeasureText(message, 30)/2, GetScreenHeight()/2 - 15, 30, RAYWHITE);
        }
        EndDrawing();
    }

    CloseWindow();
}

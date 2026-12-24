// A platformer. The level is in level.h: change the text there to change the level.

#include "raylib.h"
#include "raymath.h"
#include "level.h"
#include <string.h>

#define TILE 32
#define GRAVITY 1500.0f
#define JUMP 560.0f
#define SPEED 260.0f

typedef struct Player {
    Vector2 position;       // Top left corner
    Vector2 velocity;
    float coyote;           // Seconds left to jump after walking off an edge
    float buffer;           // Seconds for which a jump pressed too early still counts
    bool grounded;
    bool facingLeft;
} Player;

static const Vector2 playerSize = { 22, 28 };

static char level[LEVEL_HEIGHT][LEVEL_WIDTH + 1];
static Player player;
static Vector2 start;
static int coins, coinsTotal;
static float time;
static bool won;

static void LoadLevel(void)
{
    coins = 0;
    coinsTotal = 0;
    time = 0;
    won = false;
    for (int y = 0; y < LEVEL_HEIGHT; y++)
    {
        strncpy(level[y], levelText[y], LEVEL_WIDTH);
        for (int x = 0; x < LEVEL_WIDTH; x++)
        {
            if (level[y][x] == 'P') start = (Vector2){ x*TILE + 5, y*TILE + 4 };
            if (level[y][x] == 'o') coinsTotal++;
        }
    }
    player = (Player){ .position = start };
}

static char TileAt(int x, int y)
{
    if (x < 0 || x >= LEVEL_WIDTH) return '#';
    if (y < 0 || y >= LEVEL_HEIGHT) return ' ';
    return level[y][x];
}

static bool HitsWall(Vector2 position)
{
    int left = (int)floorf(position.x/TILE), right = (int)floorf((position.x + playerSize.x - 0.01f)/TILE);
    int top = (int)floorf(position.y/TILE), bottom = (int)floorf((position.y + playerSize.y - 0.01f)/TILE);
    for (int y = top; y <= bottom; y++)
    {
        for (int x = left; x <= right; x++) if (TileAt(x, y) == '#') return true;
    }
    return false;
}

// Moves along one axis and stops at walls. Returns whether it hit one.
static bool Move(float *axis, float amount)
{
    float step = (amount > 0)? 1 : -1;
    for (float left = fabsf(amount); left > 0; left -= 1)
    {
        float before = *axis;
        *axis += step*fminf(left, 1);
        if (HitsWall(player.position)) { *axis = before; return true; }
    }
    return false;
}

static void UpdatePlayer(float dt)
{
    float direction = (float)(IsKeyDown(KEY_RIGHT) || IsKeyDown(KEY_D)) - (float)(IsKeyDown(KEY_LEFT) || IsKeyDown(KEY_A));
    if (IsGamepadAvailable(0) && fabsf(GetGamepadAxisMovement(0, GAMEPAD_AXIS_LEFT_X)) > 0.2f) direction = GetGamepadAxisMovement(0, GAMEPAD_AXIS_LEFT_X);
    bool jump = IsKeyPressed(KEY_SPACE) || IsKeyPressed(KEY_UP) || IsKeyPressed(KEY_W) || IsGamepadButtonPressed(0, GAMEPAD_BUTTON_RIGHT_FACE_DOWN);
    bool holding = IsKeyDown(KEY_SPACE) || IsKeyDown(KEY_UP) || IsKeyDown(KEY_W) || IsGamepadButtonDown(0, GAMEPAD_BUTTON_RIGHT_FACE_DOWN);

    player.velocity.x = Lerp(player.velocity.x, direction*SPEED, 1 - expf(-14*dt));
    if (direction != 0) player.facingLeft = direction < 0;

    player.coyote = player.grounded? 0.09f : player.coyote - dt;
    player.buffer = jump? 0.12f : player.buffer - dt;
    if (player.buffer > 0 && player.coyote > 0)
    {
        player.velocity.y = -JUMP;
        player.buffer = player.coyote = 0;
    }
    // Let go of the key early for a lower jump
    if (!holding && player.velocity.y < -JUMP/2) player.velocity.y = -JUMP/2;

    player.velocity.y = fminf(player.velocity.y + GRAVITY*dt, 900);
    if (Move(&player.position.x, player.velocity.x*dt)) player.velocity.x = 0;
    player.grounded = false;
    if (Move(&player.position.y, player.velocity.y*dt))
    {
        player.grounded = player.velocity.y > 0;
        player.velocity.y = 0;
    }

    // What is the player touching?
    Vector2 middle = Vector2Add(player.position, Vector2Scale(playerSize, 0.5f));
    int x = (int)(middle.x/TILE), y = (int)(middle.y/TILE);
    char tile = TileAt(x, y);
    if (tile == 'o') { level[y][x] = ' '; coins++; }
    if (tile == '^' || player.position.y > LEVEL_HEIGHT*TILE + 200) player = (Player){ .position = start };
    if (tile == 'F' && coins == coinsTotal) won = true;
}

static void DrawLevel(void)
{
    for (int y = 0; y < LEVEL_HEIGHT; y++)
    {
        for (int x = 0; x < LEVEL_WIDTH; x++)
        {
            int px = x*TILE, py = y*TILE;
            switch (level[y][x])
            {
                case '#':
                    DrawRectangle(px, py, TILE, TILE, (Color){ 92, 74, 66, 255 });
                    if (TileAt(x, y - 1) != '#') DrawRectangle(px, py, TILE, 8, (Color){ 98, 168, 84, 255 });
                    break;
                case '^':
                    for (int i = 0; i < 2; i++) DrawTriangle((Vector2){ px + 8 + i*16, py + 14 }, (Vector2){ px + i*16, py + TILE }, (Vector2){ px + 16 + i*16, py + TILE }, LIGHTGRAY);
                    break;
                case 'o':
                {
                    float width = 9*fabsf(sinf((float)GetTime()*3 + x));
                    DrawEllipse(px + TILE/2, py + TILE/2, width + 1, 10, GOLD);
                    break;
                }
                case 'F':
                    DrawRectangle(px + 6, py - TILE, 4, TILE*2, DARKGRAY);
                    DrawTriangle((Vector2){ px + 10, py - TILE }, (Vector2){ px + 10, py - TILE + 22 }, (Vector2){ px + 34, py - TILE + 11 }, (coins == coinsTotal)? LIME : GRAY);
                    break;
                default: break;
            }
        }
    }
}

int main(void)
{
    InitWindow(800, 450, "Platformer");
    SetTargetFPS(60);
    LoadLevel();

    Camera2D camera = { .offset = { 400, 250 }, .target = player.position, .zoom = 1 };

    while (!WindowShouldClose())
    {
        float dt = fminf(GetFrameTime(), 0.05f);
        if (!won) { UpdatePlayer(dt); time += dt; }
        if (IsKeyPressed(KEY_R)) LoadLevel();

        camera.target = Vector2Lerp(camera.target, player.position, 1 - expf(-6*dt));
        camera.target.x = Clamp(camera.target.x, 400, LEVEL_WIDTH*TILE - 400);
        camera.target.y = fminf(camera.target.y, LEVEL_HEIGHT*TILE - 200);

        BeginDrawing();
        ClearBackground((Color){ 142, 202, 230, 255 });

        BeginMode2D(camera);
        DrawLevel();
        // Stretched by how fast it goes up or down
        float stretch = Clamp(fabsf(player.velocity.y)/2600, 0, 0.25f);
        Rectangle body = { player.position.x + playerSize.x*stretch/2, player.position.y - playerSize.y*stretch, playerSize.x*(1 - stretch), playerSize.y*(1 + stretch) };
        DrawRectangleRounded(body, 0.4f, 6, (Color){ 230, 87, 70, 255 });
        float eye = body.x + (player.facingLeft? 3 : body.width - 11);
        DrawRectangle((int)eye, (int)body.y + 7, 8, 8, WHITE);
        DrawRectangle((int)eye + (player.facingLeft? 0 : 4), (int)body.y + 9, 4, 4, BLACK);
        EndMode2D();

        DrawText(TextFormat("%d/%d coins   %.1f s", coins, coinsTotal, time), 16, 14, 20, DARKBLUE);
        if (time < 6 && !won) DrawText("Arrow keys and Space. Get every coin, then go to the flag.", 16, 420, 20, DARKBLUE);
        if (won)
        {
            DrawRectangle(0, 0, 800, 450, Fade(BLACK, 0.5f));
            const char *text = TextFormat("Done in %.1f seconds", time);
            DrawText(text, 400 - MeasureText(text, 40)/2, 180, 40, WHITE);
            DrawText("R to play again", 400 - MeasureText("R to play again", 20)/2, 240, 20, WHITE);
        }
        EndDrawing();
    }

    CloseWindow();
    return 0;
}

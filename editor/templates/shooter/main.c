// A shooter that uses arrays of structs for everything that moves.

#include "raylib.h"
#include "raymath.h"

#define WIDTH 800
#define HEIGHT 450
#define MAX_ROCKS 64
#define MAX_SHOTS 32
#define MAX_SPARKS 256

typedef struct Rock { Vector2 position, velocity; float radius, angle, spin; int sides; bool alive; } Rock;
typedef struct Shot { Vector2 position, velocity; float life; } Shot;
typedef struct Spark { Vector2 position, velocity; float life; Color color; } Spark;

static Rock rocks[MAX_ROCKS];
static Shot shots[MAX_SHOTS];
static Spark sparks[MAX_SPARKS];

static Vector2 ship, shipVelocity;
static float shipAngle, reload, safe, shake;
static int score, best, lives, wave;

static float Random(float min, float max) { return min + (max - min)*GetRandomValue(0, 10000)/10000.0f; }

static Vector2 Wrap2(Vector2 p, float margin)
{
    return (Vector2){ Wrap(p.x, -margin, WIDTH + margin), Wrap(p.y, -margin, HEIGHT + margin) };
}

static void AddRock(Vector2 position, float radius)
{
    for (int i = 0; i < MAX_ROCKS; i++)
    {
        if (rocks[i].alive) continue;
        rocks[i] = (Rock){ position, Vector2Rotate((Vector2){ Random(30, 70) + 600/radius, 0 }, Random(0, 2*PI)), radius, 0, Random(-90, 90), GetRandomValue(6, 9), true };
        return;
    }
}

static void Explode(Vector2 position, int count, Color color)
{
    for (int i = 0; i < MAX_SPARKS && count > 0; i++)
    {
        if (sparks[i].life > 0) continue;
        sparks[i] = (Spark){ position, Vector2Rotate((Vector2){ Random(20, 240), 0 }, Random(0, 2*PI)), Random(0.3f, 0.9f), color };
        count--;
    }
}

static void NextWave(void)
{
    wave++;
    for (int i = 0; i < 2 + wave; i++)
    {
        // At the edges, away from the ship
        Vector2 position = (i%2)? (Vector2){ Random(0, WIDTH), -40 } : (Vector2){ -40, Random(0, HEIGHT) };
        AddRock(position, 44);
    }
}

static void Restart(void)
{
    for (int i = 0; i < MAX_ROCKS; i++) rocks[i].alive = false;
    ship = (Vector2){ WIDTH/2, HEIGHT/2 };
    shipVelocity = (Vector2){ 0 };
    score = wave = 0;
    lives = 3;
    safe = 2;
    NextWave();
}

static void Update(float dt)
{
    if (lives > 0)
    {
        Vector2 mouse = GetMousePosition();
        shipAngle = atan2f(mouse.y - ship.y, mouse.x - ship.x);
        Vector2 push = {
            (float)(IsKeyDown(KEY_D) || IsKeyDown(KEY_RIGHT)) - (float)(IsKeyDown(KEY_A) || IsKeyDown(KEY_LEFT)),
            (float)(IsKeyDown(KEY_S) || IsKeyDown(KEY_DOWN)) - (float)(IsKeyDown(KEY_W) || IsKeyDown(KEY_UP)),
        };
        shipVelocity = Vector2Add(shipVelocity, Vector2Scale(Vector2Normalize(push), 900*dt));
        shipVelocity = Vector2Scale(shipVelocity, expf(-2.2f*dt));
        ship = Wrap2(Vector2Add(ship, Vector2Scale(shipVelocity, dt)), 12);

        reload -= dt;
        safe -= dt;
        if (reload <= 0 && (IsMouseButtonDown(MOUSE_BUTTON_LEFT) || IsKeyDown(KEY_SPACE)))
        {
            for (int i = 0; i < MAX_SHOTS; i++)
            {
                if (shots[i].life > 0) continue;
                Vector2 forward = Vector2Rotate((Vector2){ 1, 0 }, shipAngle);
                shots[i] = (Shot){ Vector2Add(ship, Vector2Scale(forward, 16)), Vector2Add(Vector2Scale(forward, 620), shipVelocity), 0.9f };
                reload = 0.14f;
                break;
            }
        }
    }
    else if (IsKeyPressed(KEY_ENTER) || IsMouseButtonPressed(MOUSE_BUTTON_RIGHT)) Restart();

    int left = 0;
    for (int i = 0; i < MAX_ROCKS; i++)
    {
        Rock *rock = &rocks[i];
        if (!rock->alive) continue;
        left++;
        rock->position = Wrap2(Vector2Add(rock->position, Vector2Scale(rock->velocity, dt)), rock->radius);
        rock->angle += rock->spin*dt;

        if (lives > 0 && safe <= 0 && CheckCollisionCircles(ship, 9, rock->position, rock->radius*0.9f))
        {
            lives--;
            safe = 2.5f;
            shake = 0.5f;
            Explode(ship, 60, SKYBLUE);
            ship = (Vector2){ WIDTH/2, HEIGHT/2 };
            shipVelocity = (Vector2){ 0 };
        }
        for (int s = 0; s < MAX_SHOTS; s++)
        {
            if (shots[s].life <= 0 || !CheckCollisionPointCircle(shots[s].position, rock->position, rock->radius)) continue;
            shots[s].life = 0;
            rock->alive = false;
            score += (int)(1000/rock->radius);
            if (score > best) best = score;
            shake = fmaxf(shake, rock->radius/200);
            Explode(rock->position, (int)rock->radius/2, ORANGE);
            if (rock->radius > 16) for (int n = 0; n < 2; n++) AddRock(rock->position, rock->radius/2 + 2);
            break;
        }
    }
    if (left == 0) NextWave();

    for (int i = 0; i < MAX_SHOTS; i++)
    {
        if (shots[i].life <= 0) continue;
        shots[i].position = Vector2Add(shots[i].position, Vector2Scale(shots[i].velocity, dt));
        shots[i].life -= dt;
    }
    for (int i = 0; i < MAX_SPARKS; i++)
    {
        if (sparks[i].life <= 0) continue;
        sparks[i].position = Vector2Add(sparks[i].position, Vector2Scale(sparks[i].velocity, dt));
        sparks[i].life -= dt;
    }
    shake = fmaxf(0, shake - dt);
}

static void Draw(void)
{
    ClearBackground((Color){ 14, 16, 28, 255 });
    SetRandomSeed(7);       // The same stars in every frame
    for (int i = 0; i < 90; i++) DrawPixel(GetRandomValue(0, WIDTH), GetRandomValue(0, HEIGHT), Fade(WHITE, 0.5f));
    SetRandomSeed((unsigned int)(GetTime()*100000));

    Camera2D camera = { .offset = { Random(-1, 1)*shake*16, Random(-1, 1)*shake*16 }, .zoom = 1 };
    BeginMode2D(camera);
    for (int i = 0; i < MAX_SPARKS; i++) if (sparks[i].life > 0) DrawCircleV(sparks[i].position, 3*sparks[i].life, Fade(sparks[i].color, fminf(1, sparks[i].life*2)));
    for (int i = 0; i < MAX_SHOTS; i++) if (shots[i].life > 0) DrawCircleV(shots[i].position, 3, YELLOW);
    for (int i = 0; i < MAX_ROCKS; i++)
    {
        if (!rocks[i].alive) continue;
        DrawPoly(rocks[i].position, rocks[i].sides, rocks[i].radius, rocks[i].angle, (Color){ 74, 78, 105, 255 });
        DrawPolyLinesEx(rocks[i].position, rocks[i].sides, rocks[i].radius, rocks[i].angle, 2, (Color){ 154, 140, 152, 255 });
    }
    if (lives > 0 && (safe <= 0 || fmodf(safe, 0.2f) > 0.1f))
    {
        Vector2 nose = Vector2Add(ship, Vector2Rotate((Vector2){ 16, 0 }, shipAngle));
        Vector2 leftWing = Vector2Add(ship, Vector2Rotate((Vector2){ -11, -11 }, shipAngle));
        Vector2 rightWing = Vector2Add(ship, Vector2Rotate((Vector2){ -11, 11 }, shipAngle));
        DrawTriangle(nose, leftWing, rightWing, SKYBLUE);
    }
    EndMode2D();

    DrawText(TextFormat("%d", score), 16, 12, 30, WHITE);
    DrawText(TextFormat("Wave %d   Lives %d   Best %d", wave, lives, best), 16, 46, 10, GRAY);
    if (wave == 1 && lives == 3 && score == 0) DrawText("WASD to fly, mouse to aim and shoot", 16, HEIGHT - 30, 20, GRAY);
    if (lives == 0)
    {
        DrawText("Game over", WIDTH/2 - MeasureText("Game over", 50)/2, 170, 50, WHITE);
        DrawText("Press Enter to play again", WIDTH/2 - MeasureText("Press Enter to play again", 20)/2, 232, 20, GRAY);
    }
}

int main(void)
{
    SetConfigFlags(FLAG_MSAA_4X_HINT);
    InitWindow(WIDTH, HEIGHT, "Rocks");
    SetTargetFPS(60);
    Restart();

    while (!WindowShouldClose())
    {
        Update(fminf(GetFrameTime(), 0.05f));
        BeginDrawing();
        Draw();
        EndDrawing();
    }

    CloseWindow();
    return 0;
}

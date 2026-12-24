// A 3D maze, seen from inside. Click the game to look around with the mouse, and press Esc to let go of it.

#include "raylib.h"
#include "raymath.h"

#define SIZE 15             // Odd: walls are between the paths
#define CELL 3.0f

static bool wall[SIZE][SIZE];
static bool gem[SIZE][SIZE];
static int gems, found;

// Digs paths from a cell, in random directions, until everything is reached
static void Dig(int x, int y)
{
    wall[y][x] = false;
    int order[4] = { 0, 1, 2, 3 };
    for (int i = 3; i > 0; i--)
    {
        int j = GetRandomValue(0, i), t = order[i];
        order[i] = order[j];
        order[j] = t;
    }
    for (int i = 0; i < 4; i++)
    {
        int dx = (order[i] == 0) - (order[i] == 1), dy = (order[i] == 2) - (order[i] == 3);
        int nx = x + dx*2, ny = y + dy*2;
        if (nx < 1 || ny < 1 || nx >= SIZE - 1 || ny >= SIZE - 1 || !wall[ny][nx]) continue;
        wall[y + dy][x + dx] = false;
        Dig(nx, ny);
    }
}

static void MakeMaze(void)
{
    gems = found = 0;
    for (int y = 0; y < SIZE; y++) for (int x = 0; x < SIZE; x++) { wall[y][x] = true; gem[y][x] = false; }
    Dig(1, 1);
    // A few more openings, so that there's more than one way
    for (int i = 0; i < 12; i++) wall[GetRandomValue(1, SIZE - 2)][GetRandomValue(1, SIZE - 2)] = false;
    while (gems < 6)
    {
        int x = GetRandomValue(1, SIZE - 2), y = GetRandomValue(1, SIZE - 2);
        if (wall[y][x] || gem[y][x] || x + y < 5) continue;
        gem[y][x] = true;
        gems++;
    }
}

static bool Blocked(float x, float z)
{
    const float r = 0.35f;
    for (int i = 0; i < 4; i++)
    {
        int cx = (int)((x + ((i & 1)? r : -r))/CELL), cz = (int)((z + ((i & 2)? r : -r))/CELL);
        if (cx < 0 || cz < 0 || cx >= SIZE || cz >= SIZE || wall[cz][cx]) return true;
    }
    return false;
}

int main(void)
{
    SetConfigFlags(FLAG_MSAA_4X_HINT);
    InitWindow(800, 450, "Maze");
    SetExitKey(KEY_NULL);           // Esc lets go of the mouse
    SetTargetFPS(60);
    MakeMaze();

    // One texture, made here: bricks for the walls
    Image image = GenImageColor(64, 64, (Color){ 150, 110, 92, 255 });
    for (int row = 0; row < 4; row++)
    {
        ImageDrawRectangle(&image, 0, row*16, 64, 2, (Color){ 92, 68, 60, 255 });
        for (int i = 0; i < 3; i++) ImageDrawRectangle(&image, i*32 + (row%2)*16, row*16, 2, 16, (Color){ 92, 68, 60, 255 });
    }
    Texture2D bricks = LoadTextureFromImage(image);
    UnloadImage(image);
    Model block = LoadModelFromMesh(GenMeshCube(CELL, CELL, CELL));
    block.materials[0].maps[MATERIAL_MAP_DIFFUSE].texture = bricks;

    Camera3D camera = { .position = { 1.5f*CELL, 1.6f, 1.5f*CELL }, .up = { 0, 1, 0 }, .fovy = 70, .projection = CAMERA_PERSPECTIVE };
    float yaw = 0.8f, pitch = 0, walked = 0;
    DisableCursor();

    while (!WindowShouldClose())
    {
        float dt = fminf(GetFrameTime(), 0.05f);

        // Look
        Vector2 mouse = GetMouseDelta();
        yaw -= mouse.x*0.0025f;
        pitch = Clamp(pitch - mouse.y*0.0025f, -1.4f, 1.4f);
        yaw += ((float)IsKeyDown(KEY_LEFT) - (float)IsKeyDown(KEY_RIGHT))*2.2f*dt;

        // Walk, one axis at a time, to slide along walls
        Vector2 move = {
            (float)IsKeyDown(KEY_D) - (float)IsKeyDown(KEY_A),
            (float)(IsKeyDown(KEY_W) || IsKeyDown(KEY_UP)) - (float)(IsKeyDown(KEY_S) || IsKeyDown(KEY_DOWN)),
        };
        move = Vector2Scale(Vector2Normalize(move), (IsKeyDown(KEY_LEFT_SHIFT)? 7 : 4.2f)*dt);
        float dx = sinf(yaw)*move.y - cosf(yaw)*move.x, dz = cosf(yaw)*move.y + sinf(yaw)*move.x;
        if (!Blocked(camera.position.x + dx, camera.position.z)) camera.position.x += dx;
        if (!Blocked(camera.position.x, camera.position.z + dz)) camera.position.z += dz;
        walked += Vector2Length(move);
        camera.position.y = 1.6f + 0.05f*sinf(walked*3.2f);
        camera.target = Vector3Add(camera.position, (Vector3){ sinf(yaw)*cosf(pitch), sinf(pitch), cosf(yaw)*cosf(pitch) });

        int cx = (int)(camera.position.x/CELL), cz = (int)(camera.position.z/CELL);
        if (gem[cz][cx]) { gem[cz][cx] = false; found++; }
        if (found == gems && IsKeyPressed(KEY_ENTER))
        {
            MakeMaze();
            camera.position = (Vector3){ 1.5f*CELL, 1.6f, 1.5f*CELL };
        }

        BeginDrawing();
        ClearBackground((Color){ 126, 170, 200, 255 });
        BeginMode3D(camera);
        DrawPlane((Vector3){ SIZE*CELL/2, 0, SIZE*CELL/2 }, (Vector2){ SIZE*CELL, SIZE*CELL }, (Color){ 88, 110, 78, 255 });
        for (int z = 0; z < SIZE; z++)
        {
            for (int x = 0; x < SIZE; x++)
            {
                Vector3 middle = { (x + 0.5f)*CELL, CELL/2, (z + 0.5f)*CELL };
                if (wall[z][x])
                {
                    // Walls get darker with distance
                    float light = Clamp(1.15f - Vector3Distance(middle, camera.position)/28, 0.25f, 1);
                    DrawModel(block, middle, 1, ColorBrightness(WHITE, light - 1));
                }
                if (gem[z][x])
                {
                    float y = 1.2f + 0.15f*sinf((float)GetTime()*2 + x);
                    Vector3 position = { middle.x, y, middle.z };
                    DrawCylinderEx(position, (Vector3){ position.x, y + 0.35f, position.z }, 0.25f, 0, 6, MAGENTA);
                    DrawCylinderEx(position, (Vector3){ position.x, y - 0.35f, position.z }, 0.25f, 0, 6, PURPLE);
                }
            }
        }
        EndMode3D();

        // The map
        const int s = 7;
        DrawRectangle(800 - SIZE*s - 14, 14, SIZE*s, SIZE*s, Fade(BLACK, 0.45f));
        for (int z = 0; z < SIZE; z++)
        {
            for (int x = 0; x < SIZE; x++)
            {
                int px = 800 - SIZE*s - 14 + x*s, py = 14 + z*s;
                if (wall[z][x]) DrawRectangle(px, py, s, s, Fade(WHITE, 0.6f));
                if (gem[z][x]) DrawCircle(px + s/2, py + s/2, 2, MAGENTA);
            }
        }
        DrawCircle((int)(800 - SIZE*s - 14 + camera.position.x/CELL*s), (int)(14 + camera.position.z/CELL*s), 3, YELLOW);

        DrawText(TextFormat("%d of %d gems", found, gems), 16, 14, 20, WHITE);
        if (GetTime() < 8) DrawText("Click, then WASD to walk and the mouse to look around", 16, 420, 20, WHITE);
        if (found == gems) DrawText("You found them all. Enter makes a new maze.", 400 - MeasureText("You found them all. Enter makes a new maze.", 20)/2, 210, 20, WHITE);
        EndDrawing();
    }

    CloseWindow();
    return 0;
}

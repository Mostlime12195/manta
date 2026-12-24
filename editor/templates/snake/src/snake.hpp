#pragma once

#include "raylib.h"
#include <deque>

struct Cell {
    int x = 0;
    int y = 0;
    bool operator==(const Cell &) const = default;
};

class Snake {
public:
    Snake(int columns, int rows);

    void turn(Cell direction);
    /// Moves by one cell. Returns false when the snake bites itself.
    bool step();
    /// Whether some part of it is in a cell.
    bool covers(Cell cell) const;
    void grow() { growth += 3; }

    Cell head() const { return body.front(); }
    const std::deque<Cell> &cells() const { return body; }

private:
    int columns, rows;
    int growth = 2;
    Cell direction = { 1, 0 };
    Cell next = { 1, 0 };
    std::deque<Cell> body;
};

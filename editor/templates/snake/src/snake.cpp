#include "snake.hpp"
#include <algorithm>

Snake::Snake(int columns, int rows) : columns(columns), rows(rows)
{
    body.push_back({ columns/2, rows/2 });
}

void Snake::turn(Cell to)
{
    // It can't turn back into itself
    if (to.x != -direction.x || to.y != -direction.y) next = to;
}

bool Snake::covers(Cell cell) const
{
    return std::ranges::find(body, cell) != body.end();
}

bool Snake::step()
{
    direction = next;
    Cell to = { (head().x + direction.x + columns)%columns, (head().y + direction.y + rows)%rows };

    if (growth > 0) growth--;
    else body.pop_back();

    if (covers(to)) return false;
    body.push_front(to);
    return true;
}

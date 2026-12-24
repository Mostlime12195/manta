// Called at the start of each loop (loop-guard.js puts the calls in). Counts
// down, and now and then asks the engine whether the page needs a turn.
extern int __manta_ticks;
extern void __manta_tick(void);

__attribute__((used, visibility("default"))) void __manta_loop(void)
{
    if (--__manta_ticks <= 0) __manta_tick();
}

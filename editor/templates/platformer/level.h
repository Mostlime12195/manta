#ifndef LEVEL_H
#define LEVEL_H

// #  ground     o  coin     ^  spikes
// P  where the player starts     F  the flag

#define LEVEL_WIDTH 64
#define LEVEL_HEIGHT 14

static const char *levelText[LEVEL_HEIGHT] = {
    "                                                                ",
    "                                                                ",
    "                                         o o                    ",
    "                                        #####                   ",
    "                          o                                     ",
    "                        ####      ###           o               ",
    "             o  o                              ###              ",
    "            ######   #        ##         ##                     ",
    "                                    ##            ##    o       ",
    "      o                                                ###      ",
    "     ###          ##                                         F  ",
    " P           o           o      ^^       o            ##   #### ",
    "########   ######^^###############^^###########   ##############",
    "########   ####################################   ##############",
};

#endif

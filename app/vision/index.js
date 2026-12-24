const vision = require("./engine");
const understanding = require("./understanding");
const activity = require("./activity");
const locator = require("./locator");

module.exports = { ...vision, ...understanding, ...activity, ...locator };

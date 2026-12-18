const { merge } = require("webpack-merge");
const config = require("./config");

// Opt-in: exposes the dev server to every device on the local network.
module.exports = merge(config, {
	devServer: {
		host: "0.0.0.0",
	},
});

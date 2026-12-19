// Lets Node run the game's TypeScript files, which import each other without the ".ts" ending.
import { registerHooks } from "node:module";

registerHooks({
	resolve(specifier, context, nextResolve) {
		try {
			return nextResolve(specifier, context);
		} catch (error) {
			if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".")) {
				return nextResolve(`${specifier}.ts`, context);
			}
			throw error;
		}
	},
});

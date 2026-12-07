import packager from "electron-packager";

try {
	const paths = await packager({
		dir: "dist",
		overwrite: true,
		extraResource: "resources",
	});
	if (!paths.length) {
		throw new Error("electron-packager did not return an output path");
	}
	console.log(`Packaged: ${paths.join(", ")}`);
} catch (err) {
	console.error(err);
	process.exit(1);
}

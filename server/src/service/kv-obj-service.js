const kvObjService = {

	async putObj(c, key, content, metadata) {
		await c.env.kv.put(key, content, { metadata: metadata });
	},

	async deleteObj(c, keys) {

		if (typeof keys === 'string') {
			keys = [keys];
		}

		if (keys.length === 0) {
			return;
		}

		await Promise.all(keys.map( key => c.env.kv.delete(key)));
	},

	async getObj(c, key) {
		const obj = await c.env.kv.getWithMetadata(key, { type: "arrayBuffer"});
		if (obj.value == null) {
			return null;
		}

		const headers = new Headers({
			'Content-Type': obj.metadata?.contentType || 'application/octet-stream',
			'Content-Length': String(obj.value.byteLength)
		});
		if (obj.metadata?.cacheControl) headers.set('Cache-Control', obj.metadata.cacheControl);
		return new Response(obj.value, { headers });
	}
};

export default kvObjService;

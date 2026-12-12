import s3Service from './s3-service.js';
import settingService from './setting-service.js';
import kvObjService from './kv-obj-service.js';

const r2Service = {

	async storageType(c) {

		const setting = await settingService.query(c);
		const { bucket, endpoint, s3AccessKey, s3SecretKey } = setting;

		if (!!(bucket && endpoint && s3AccessKey && s3SecretKey)) {
			return 'S3';
		}

		if (c.env.r2) {
			return 'R2';
		}

		return 'KV';
	},

	async putObj(c, key, content, metadata) {

		const storageType = await this.storageType(c);

		if (storageType === 'KV') {
			await kvObjService.putObj(c, key, content, metadata);
		}

		if (storageType === 'R2') {
			await c.env.r2.put(key, content, {
				httpMetadata: { ...metadata }
			});
		}

		if (storageType === 'S3') {
			await s3Service.putObj(c, key, content, metadata);
		}

	},

	async getObj(c, key) {
		const storageType = await this.storageType(c);

		if (storageType === 'S3') {
			const object = await s3Service.getObj(c, key);
			if (object) return object;
		}
		if (c.env.r2) {
			const object = await c.env.r2.get(key);
			if (object) {
				const headers = new Headers();
				const { contentType, cacheControl } = object.httpMetadata || {};
				headers.set('Content-Type', contentType || 'application/octet-stream');
				if (cacheControl) headers.set('Cache-Control', cacheControl);
				headers.set('Content-Length', String(object.size));
				return new Response(object.body, { headers });
			}
		}
		// Objects written before an R2/S3 migration can still reside in KV.
		return c.env.kv ? kvObjService.getObj(c, key) : null;
	},

	async delete(c, key) {

		const storageType = await this.storageType(c);

		if (storageType === 'KV') {
			await kvObjService.deleteObj(c, key);
		}

		if (storageType === 'R2') {
			await c.env.r2.delete(key);
		}

		if (storageType === 'S3'){
			await s3Service.deleteObj(c, key);
		}

	}

};
export default r2Service;

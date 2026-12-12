import BizError from '../error/biz-error.js';
import userService from './user-service.js';
import emailUtils from '../utils/email-utils.js';
import { isDel, settingConst, userConst } from '../const/entity-const.js';
import JwtUtils from '../utils/jwt-utils.js';
import { v4 as uuidv4 } from 'uuid';
import KvConst from '../const/kv-const.js';
import constant from '../const/constant.js';
import verifyUtils from '../utils/verify-utils.js';
import accountService from './account-service.js';
import settingService from './setting-service.js';
import cryptoUtils from '../utils/crypto-utils.js';
import turnstileService from './turnstile-service.js';
import roleService from './role-service.js';
import regKeyService from './reg-key-service.js';
import dayjs from 'dayjs';
import { toUtc } from '../utils/date-uitil.js';
import { t } from '../i18n/i18n.js';
import verifyRecordService from './verify-record-service.js';
import orm from '../entity/orm.js';
import user from '../entity/user.js';
import account from '../entity/account.js';
import { and, asc, eq } from 'drizzle-orm';

const loginService = {

	async register(c, params, oauth = false) {

		const { email, password, token, code } = params;

		let { regKey, register, registerVerify, regVerifyCount, minEmailPrefix, emailPrefixFilter } = await settingService.query(c)

		if (oauth) {
			registerVerify = settingConst.registerVerify.CLOSE;
			register = settingConst.register.OPEN;
		}

		if (register === settingConst.register.CLOSE) {
			throw new BizError(t('regDisabled'));
		}

		if (typeof email === 'string' && email.trim().toLowerCase() === c.env.admin?.toLowerCase()) {
			throw new BizError(t('isRegAccount'));
		}

		if (!verifyUtils.isEmail(email)) {
			throw new BizError(t('notEmail'));
		}

		if (emailUtils.getName(email).length < minEmailPrefix) {
			throw new BizError(t('minEmailPrefix', { msg: minEmailPrefix } ));
		}

		if (emailPrefixFilter.some(content => emailUtils.getName(email).includes(content)))  {
			throw new BizError(t('banEmailPrefix'));
		}

		if (emailUtils.getName(email).length > 64) {
			throw new BizError(t('emailLengthLimit'));
		}

		if (password.length > 30) {
			throw new BizError(t('pwdLengthLimit'));
		}

		if (password.length < 6) {
			throw new BizError(t('pwdMinLength'));
		}

		if (!c.env.domain.includes(emailUtils.getDomain(email))) {
			throw new BizError(t('notEmailDomain'));
		}

		let type = null;
		let regKeyId = 0

		if (regKey === settingConst.regKey.OPEN || regKey === settingConst.regKey.OPTIONAL) {
			const required = regKey === settingConst.regKey.OPEN
			const result = await this.validateRegKey(c, code, required)
			type = result?.type
			regKeyId = result?.regKeyId
		}

		const accountRow = await accountService.selectByEmailIncludeDel(c, email);

		if (accountRow && accountRow.isDel === isDel.DELETE) {
			throw new BizError(t('isDelUser'));
		}

		if (accountRow) {
			throw new BizError(t('isRegAccount'));
		}

		let defType = null

		if (!type) {
			const roleRow = await roleService.selectDefaultRole(c);
			defType = roleRow.roleId
		}


		const roleRow = await roleService.selectById(c, type || defType);

		if(!roleService.hasAvailDomainPerm(roleRow.availDomain, email)) {

			if (type) {
				throw new BizError(t('noDomainPermRegKey'),403)
			}

			if (defType) {
				throw new BizError(t('noDomainPermReg'),403)
			}

		}

		let regVerifyOpen = false

		if (registerVerify === settingConst.registerVerify.OPEN) {
			regVerifyOpen = true
			await turnstileService.verify(c,token)
		}

		if (registerVerify === settingConst.registerVerify.COUNT) {
			regVerifyOpen = await verifyRecordService.isOpenRegVerify(c, regVerifyCount);
			if (regVerifyOpen) {
				await turnstileService.verify(c,token)
			}
		}

		const { salt, hash } = await cryptoUtils.hashPassword(password);

		const userId = await userService.insert(c, { email, regKeyId,password: hash, salt, type: type || defType });

		await accountService.insert(c, { userId: userId, email, name: emailUtils.getName(email) });

		await userService.updateUserInfo(c, userId, true);

		if (regKey !== settingConst.regKey.CLOSE && type) {
			await regKeyService.reduceCount(c, code, 1);
		}

		if (registerVerify === settingConst.registerVerify.COUNT && !regVerifyOpen) {
			const row = await verifyRecordService.increaseRegCount(c);
			return {regVerifyOpen: row.count >= regVerifyCount}
		}

		return {regVerifyOpen}

	},

	async validateRegKey(c, code, required) {

		if (!code) {
			if (required) throw new BizError(t('emptyRegKey'));
			return null;
		}

		const regKeyRow = await regKeyService.selectByCode(c, code);

		if (!regKeyRow) {
			if (required) throw new BizError(t('notExistRegKey'));
			return null;
		}

		const today = toUtc().tz('Asia/Shanghai').startOf('day')
		const expireTime = toUtc(regKeyRow.expireTime).tz('Asia/Shanghai').startOf('day');

		if (regKeyRow.count <= 0 || expireTime.isBefore(today)) {
			if (required) throw new BizError(t('regKeyExpire'));
			return null;
		}

		return { type: regKeyRow.roleId, regKeyId: regKeyRow.regKeyId };
	},

	async login(c, params, noVerifyPwd = false) {

		const { email, password } = params;

		if ((!email || !password) && !noVerifyPwd) {
			throw new BizError(t('emailAndPwdEmpty'));
		}

		const userRow = await userService.selectByEmailIncludeDel(c, email);

		if (!userRow) {
			throw new BizError(t('notExistUser'));
		}

		if(userRow.isDel === isDel.DELETE) {
			throw new BizError(t('isDelUser'));
		}

		if(userRow.status === userConst.status.BAN) {
			throw new BizError(t('isBanUser'));
		}

		if (!await cryptoUtils.verifyPassword(password, userRow.salt, userRow.password) && !noVerifyPwd) {
			throw new BizError(t('IncorrectPwd'));
		}

		//旧的单轮 SHA-256 哈希在登录成功后升级为 PBKDF2
		if (!noVerifyPwd && cryptoUtils.isLegacyHash(userRow.password)) {
			const { salt, hash } = await cryptoUtils.hashPassword(password);
			await orm(c).update(user).set({ password: hash, salt }).where(and(eq(user.userId, userRow.userId), eq(user.password, userRow.password))).run();
		}

		return await this.issueToken(c, userRow);
	},

	/**
	 * 用「自建邮箱地址 + 密码」登录。
	 *
	 * 网页端登录只能用注册时的主邮箱；但第三方邮件客户端（iOS 邮件 / Outlook / Thunderbird）
	 * 里用户填的是某个自建邮箱地址，所以这里按 account 表反查归属用户后再校验密码，
	 * 登录成功即返回该用户下所有邮箱，方便客户端把每个邮箱映射成一个 IMAP 文件夹。
	 */
	async loginByAccount(c, params) {

		const { email, password } = params;

		if (!email || !password) {
			throw new BizError(t('emailAndPwdEmpty'));
		}

		const accountRow = await accountService.selectByEmailIncludeDel(c, email);

		if (!accountRow) {
			throw new BizError(t('notExistUser'));
		}

		if (accountRow.isDel === isDel.DELETE) {
			throw new BizError(t('isDelUser'));
		}

		const userRow = await userService.selectByIdIncludeDel(c, accountRow.userId);

		if (!userRow) {
			throw new BizError(t('notExistUser'));
		}

		if (userRow.isDel === isDel.DELETE) {
			throw new BizError(t('isDelUser'));
		}

		if (userRow.status === userConst.status.BAN) {
			throw new BizError(t('isBanUser'));
		}

		if (!await cryptoUtils.verifyPassword(password, userRow.salt, userRow.password)) {
			throw new BizError(t('IncorrectPwd'));
		}

		if (cryptoUtils.isLegacyHash(userRow.password)) {
			const { salt, hash } = await cryptoUtils.hashPassword(password);
			await orm(c).update(user).set({ password: hash, salt }).where(and(eq(user.userId, userRow.userId), eq(user.password, userRow.password))).run();
		}

		const token = await this.issueToken(c, userRow);

		const accountList = await orm(c).select().from(account)
			.where(and(eq(account.userId, userRow.userId), eq(account.isDel, isDel.NORMAL)))
			.orderBy(asc(account.sort), asc(account.accountId))
			.all();

		return {
			token,
			email: userRow.email,
			account: accountRow,
			accounts: accountList
		};
	},

	/**
	 * 签发 JWT 并登记到 KV 会话表（网页登录与客户端登录共用）。
	 */
	async issueToken(c, userRow) {

		const uuid = uuidv4();
		const jwt = await JwtUtils.generateToken(c,{ userId: userRow.userId, token: uuid, sessionVersion: userRow.sessionVersion }, constant.TOKEN_EXPIRE);

		const previous = await c.env.kv.get(KvConst.AUTH_INFO + userRow.userId, { type: 'json' });
		const tokens = previous?.user?.email === userRow.email ? previous.tokens.slice(-9) : [];
		const authInfo = {
			tokens: [...tokens, uuid],
			user: { userId: userRow.userId, email: userRow.email },
			refreshTime: dayjs().toISOString()
		};

		await userService.updateUserInfo(c, userRow.userId);

		await c.env.kv.put(KvConst.AUTH_INFO + userRow.userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
		return jwt;
	},

	async logout(c, userId) {
		const token = c.get('sessionToken');
		const authInfo = await c.env.kv.get(KvConst.AUTH_INFO + userId, { type: 'json' });
		const index = authInfo.tokens.findIndex(item => item === token);
		if (index < 0) return;
		authInfo.tokens.splice(index, 1);
		await c.env.kv.put(KvConst.AUTH_INFO + userId, JSON.stringify(authInfo), { expirationTtl: constant.TOKEN_EXPIRE });
	}

};

export default loginService;

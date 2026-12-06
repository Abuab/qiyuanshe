import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common'
import { smsConfig, isSmsConfigured } from '../config/sms'
import { callTencentApi } from '../eid-auth/eid-tencent.util'

/**
 * 腾讯云短信发送服务
 *
 * 通过腾讯云 SMS API（2021-01-11）发送短信验证码。
 * 敏感配置（SecretId/SecretKey/SmsSdkAppId/签名/模板）全部从环境变量读取。
 */
@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name)

  /** 发送短信验证码（phone 为 11 位大陆手机号） */
  async sendVerificationCode(phone: string, code: string): Promise<void> {
    const cfg = smsConfig()
    if (!isSmsConfigured()) {
      throw new ServiceUnavailableException('短信服务暂未开通，请使用手机号快捷登录')
    }

    const response = await callTencentApi({
      service: 'sms',
      host: 'sms.tencentcloudapi.com',
      version: '2021-01-11',
      action: 'SendSms',
      region: cfg.region,
      params: {
        PhoneNumberSet: [`+86${phone}`],
        SmsSdkAppId: cfg.sdkAppId,
        SignName: cfg.signName,
        TemplateId: cfg.templateId,
        TemplateParamSet: [code],
      },
      secretId: cfg.secretId,
      secretKey: cfg.secretKey,
    })

    // 校验单条发送结果：SendSms 整体成功不代表目标手机号真正送达（黑名单/运营商拒绝/频控会体现在 SendStatusSet）
    const statuses = response?.SendStatusSet
    const first = Array.isArray(statuses) && statuses.length > 0 ? statuses[0] : null
    if (!first || first.Code !== 'Ok') {
      const code = String(first?.Code || '')
      const msg = String(first?.Message || '')
      // 账户欠费 / 套餐包耗尽：属于平台侧资源问题，对外统一提示为服务暂不可用
      if (/InsufficientBalance|Arrears/i.test(code) || /insufficient balance|arrears/i.test(msg)) {
        this.logger.error(`[sms] 短信套餐包余额不足或欠费，请及时续费：code=${code} msg=${msg}`)
        throw new ServiceUnavailableException('短信服务暂不可用，请稍后再试或联系客服')
      }
      this.logger.error(`[sms] 发送失败：code=${code} msg=${msg}`)
      throw new ServiceUnavailableException('短信发送失败，请稍后重试')
    }

    this.logger.debug(`[sms] SendSms 返回: ${JSON.stringify(response)}`)
  }
}

import clsx from 'clsx'
import BailianIcon from '../../assets/icons/bailian.svg'
import CustomProviderIcon from '../../assets/icons/custom-provider.svg'
import DeepSeekIcon from '../../assets/icons/deepseek.svg'
import KimiIcon from '../../assets/icons/kimi.svg'
import SiliconFlowIcon from '../../assets/icons/siliconflow.svg'
import ZhipuIcon from '../../assets/icons/zhipu.svg'
import styles from './ProviderIcon.module.css'

const ICONS: Record<string, typeof CustomProviderIcon> = {
  'deepseek-official': DeepSeekIcon,
  dashscope: BailianIcon,
  zhipu: ZhipuIcon,
  moonshot: KimiIcon,
  siliconflow: SiliconFlowIcon,
  'custom-provider': CustomProviderIcon,
}

export const ProviderIcon = ({
  providerId,
  className,
}: {
  providerId: string
  className?: string
}) => {
  const Icon = ICONS[providerId] ?? CustomProviderIcon
  return <Icon className={clsx(styles.icon, className)} aria-hidden focusable="false" />
}

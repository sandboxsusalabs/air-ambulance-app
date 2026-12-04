import { useEffect } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import EmergencyPage from './pages/EmergencyPage'
import ConditionStep from './pages/ConditionStep'
import HospitalsStepShell from './pages/HospitalsStepShell'
import FlowStepIndicator from './components/FlowStepIndicator'
import { useFlowStore } from './state/flowStore'
import './pages/ConditionStep.css'

export default function App() {
  const step = useFlowStore((state) => state.step)
  const goBack = useFlowStore((state) => state.goBack)

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined

    StatusBar.setStyle({ style: Style.Dark }).catch(() => {})
    StatusBar.setBackgroundColor({ color: '#f8fbfd' }).catch(() => {})
    StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {})

    let listener
    CapacitorApp.addListener('backButton', () => {
      const state = useFlowStore.getState()
      if (state.nativeBackHandler?.()) return
      if (state.step === 'condition') CapacitorApp.exitApp()
      else state.goBack()
    }).then((handle) => { listener = handle })
    return () => { listener?.remove() }
  }, [])

  if (step === 'condition') return <ConditionStep />
  if (step === 'hospitals') return <HospitalsStepShell />
  return <div className="flow-journey-shell"><EmergencyPage /><div className="flow-journey-controls"><FlowStepIndicator active="journey" onBack={goBack} /></div></div>
}

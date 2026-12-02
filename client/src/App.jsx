import EmergencyPage from './pages/EmergencyPage'
import ConditionStep from './pages/ConditionStep'
import HospitalsStepShell from './pages/HospitalsStepShell'
import FlowStepIndicator from './components/FlowStepIndicator'
import { useFlowStore } from './state/flowStore'
import './pages/ConditionStep.css'

export default function App() {
  const step = useFlowStore((state) => state.step)
  const goBack = useFlowStore((state) => state.goBack)
  if (step === 'condition') return <ConditionStep />
  if (step === 'hospitals') return <HospitalsStepShell />
  return <div className="flow-journey-shell"><EmergencyPage /><div className="flow-journey-controls"><FlowStepIndicator active="journey" onBack={goBack} /></div></div>
}

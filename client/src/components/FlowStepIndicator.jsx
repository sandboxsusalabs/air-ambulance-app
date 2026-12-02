import { ArrowLeft, Check } from 'lucide-react'

const steps = [{ id: 'condition', label: 'Condition' }, { id: 'hospitals', label: 'Hospitals' }, { id: 'journey', label: 'Journey' }]

export default function FlowStepIndicator({ active, onBack }) {
  const activeIndex = steps.findIndex((step) => step.id === active)
  return <div className="flow-stepper-shell">
    {activeIndex > 0 && <button type="button" className="flow-back-button" onClick={onBack}><ArrowLeft size={16} /><span>Back</span></button>}
    <nav className="flow-step-indicator" aria-label="Booking steps">
      {steps.map((step, index) => {
        const complete = index < activeIndex
        return <div className={`flow-step ${active === step.id ? 'active' : ''} ${complete ? 'complete' : ''}`} key={step.id}>
          <span>{complete ? <Check size={13} /> : index + 1}</span><b>{step.label}</b>{index < steps.length - 1 && <i />}
        </div>
      })}
    </nav>
  </div>
}

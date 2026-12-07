import { Component } from 'react'
import { RefreshCw } from 'lucide-react'
import './ErrorBoundary.css'

export default class ErrorBoundary extends Component {
  state = { error: null, retry: 0 }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Dispatch screen render failed:', error, info.componentStack)
  }

  handleRetry = () => this.setState((state) => ({ error: null, retry: state.retry + 1 }))

  render() {
    if (this.state.error) {
      return <section className={`app-error-boundary ${this.props.compact ? 'compact' : ''}`} role="alert">
        <span className="app-error-mark">!</span>
        <div><b>Something went wrong</b><p>This part of the page could not load.</p><button type="button" onClick={this.handleRetry}><RefreshCw size={14} />Retry</button></div>
      </section>
    }
    return <div key={this.state.retry} className="app-error-boundary-content">{this.props.children}</div>
  }
}


import { mount } from 'svelte'
import App from './App.svelte'
import '../../design/tokens.css'
import '../shared/dark-tokens.css'
import '../shared/surfaces.css'
import '../shared/folds.css'
import '../shared/select.css'
import './app.css'
import { requireTopLevelFrame } from '../shared/frame-guard'

if (requireTopLevelFrame()) {
  mount(App, { target: document.getElementById('app')! })
}

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './landing.css';
import { Contact } from './ContactPage';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Contact />
  </StrictMode>,
);

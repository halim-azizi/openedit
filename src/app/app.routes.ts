import { Routes } from '@angular/router';
import { unsavedChangesGuard } from './core/guards/unsaved-changes.guard';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'OpenEdit — Private Browser Document Editor',
    loadComponent: () => import('./features/home/home.component').then((m) => m.HomeComponent),
  },
  {
    path: 'pdf',
    title: 'PDF Editor — OpenEdit',
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./features/pdf-editor/components/pdf-editor.component').then(
        (m) => m.PdfEditorComponent,
      ),
  },
  {
    path: 'docx',
    title: 'Word (DOCX) Editor — OpenEdit',
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./features/docx-editor/components/docx-editor.component').then(
        (m) => m.DocxEditorComponent,
      ),
  },
  {
    path: 'pptx',
    title: 'PowerPoint (PPTX) Editor — OpenEdit',
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./features/pptx-editor/components/pptx-editor.component').then(
        (m) => m.PptxEditorComponent,
      ),
  },
  {
    path: 'privacy',
    title: 'Privacy & Local Storage — OpenEdit',
    loadComponent: () =>
      import('./features/privacy/privacy.component').then((m) => m.PrivacyComponent),
  },
  {
    path: 'help',
    title: 'Help & Limitations — OpenEdit',
    loadComponent: () => import('./features/help/help.component').then((m) => m.HelpComponent),
  },
  {
    path: '**',
    title: 'Not Found — OpenEdit',
    loadComponent: () =>
      import('./features/not-found/not-found.component').then((m) => m.NotFoundComponent),
  },
];

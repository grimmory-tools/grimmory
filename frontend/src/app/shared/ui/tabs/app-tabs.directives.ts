import { Directive } from '@angular/core';
import { TabContent, TabPanel, Tabs } from '@angular/aria/tabs';

@Directive({
  selector: '[appTabs]',
  hostDirectives: [Tabs],
})
export class AppTabsDirective {}

@Directive({
  selector: '[appTabPanel]',
  hostDirectives: [{ directive: TabPanel, inputs: ['value: appTabPanel'] }],
  host: { class: 'inert:hidden' },
})
export class AppTabPanelDirective {}

@Directive({
  selector: 'ng-template[appTabContent]',
  hostDirectives: [TabContent],
})
export class AppTabContentDirective {}

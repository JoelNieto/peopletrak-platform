import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { CompanyLogo, companyInitials } from './company-logo';

describe('companyInitials', () => {
  it('takes two initials, skipping the company type', () => {
    expect(companyInitials('Comercial Las Brisas, S.A.')).toBe('CL');
    expect(companyInitials('Skooltrak Tech, S.A.')).toBe('ST');
    expect(companyInitials('Quadratic')).toBe('Q');
    expect(companyInitials('Acme Inc.')).toBe('A');
  });
});

describe('CompanyLogo', () => {
  it('shows the initials at the given size when there is no logo', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(CompanyLogo);
    fixture.componentRef.setInput('company', {
      id: 'c1',
      legalName: 'Servicios Sol',
      logoVersion: null,
    });
    fixture.componentRef.setInput('size', 40);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent?.trim()).toBe('SS');
    expect(el.querySelector('span')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.style.getPropertyValue('--logo-size')).toBe('40px');
    expect(el.classList.contains('has-logo')).toBe(false);
  });
});

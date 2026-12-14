// Helppora contact details (used by the WhatsApp, Call Now, Chatbot and footer).
export const WHATSAPP_NUMBER = '919187133115';
export const PHONE_NUMBER = '+919187133115';
export const PHONE_DISPLAY = '+91 9187133115';
export const EMAIL = 'helpporahelpyourself@gmail.com';

export const whatsappLink = (text = '') =>
  `https://wa.me/${WHATSAPP_NUMBER}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

// WhatsApp message layout: customer name, customer email, address, type of service
export const bookingMessage = ({ name = '', email = '', address = '', type = '' } = {}) =>
  `Hello Helppora,\nCustomer name: ${name}\nCustomer email: ${email}\nAddress: ${address}\nType of service: ${type}`;

// Sections of the home page that are not shown. Put a section id here to hide it, remove it to show it again.
// The ids are 'inside' (Inside House Manager) and 'outside' (Outside House Manager).
export const HIDDEN_MANAGER_IDS = ['inside'];

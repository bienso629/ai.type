import { Pipe, PipeTransform } from "@angular/core";
import { DomSanitizer } from "@angular/platform-browser";

import * as $ from 'jquery';

const toTimestamp = (strDate: any) => {
    var datum = Date.parse(strDate);
    return datum / 1000;
}

@Pipe({
    name: "checkExpirationDate",
    standalone: false
})
export class CheckExpirationDate implements PipeTransform {
    transform(activationInfo: any, expirationDate: any) {
        if (!activationInfo) {
            return false;
        } else if (activationInfo) {
            const date = new Date();
            const expirationDateT = toTimestamp(expirationDate);
            const dateT = toTimestamp(date);

            if ((expirationDateT - dateT) > 0) {
                return false;
            } else {
                return true;
            }
        } else {
            return false;
        }
    }
}

@Pipe({
    name: "isFirefox",
    standalone: false
})
export class isFirefoxPipe implements PipeTransform {
    transform() {
        const agent = window.navigator.userAgent.toLowerCase()
        switch (true) {
            case agent.indexOf('edge') > -1:
                return 'edge';
            case agent.indexOf('opr') > -1 && !!(<any>window).opr:
                return 'opera';
            case agent.indexOf('chrome') > -1 && !!(<any>window).chrome:
                return 'chrome';
            case agent.indexOf('trident') > -1:
                return 'ie';
            case agent.indexOf('firefox') > -1:
                return 'firefox';
            case agent.indexOf('safari') > -1:
                return 'safari';
            default:
                return 'other';
        }
    }
}

@Pipe({
    name: "isObject",
    standalone: false
})
export class IsObjectPipe implements PipeTransform {
    transform(item: any) {
        if (typeof item === "object") {
            return true;
        }
        else
            return false;
    }
}

@Pipe({
    name: "isIframe",
    standalone: false
})
export class IsIframe implements PipeTransform {
    transform(value: any) {
        var tagsFound = [];
        if (value) {
            value.replace(/(<([^>]+)>)/gi, (m: string, m1: string, m2: string) => {
                if (m2.indexOf('iframe') >= 0) {
                    tagsFound.push(m);
                } else {
                    tagsFound.push();
                }
            });
        }

        if (tagsFound.length > 0) {
            return true;
        } else {
            return false;
        }
    }
}

@Pipe({
    name: "isMp3",
    standalone: false
})
export class IsMp3 implements PipeTransform {
    transform(value: any) {
        if (value.indexOf('.mp3') >= 0) {
            return true;
        } else {
            return false;
        }
    }
}

@Pipe({
    name: 'hackHTML',
    standalone: false
})
export class HackHTMLPipe implements PipeTransform {
    transform(value: any, tag: any): any {
        value = value.map((item: any) => {
            return item = `<${tag}>${item}</${tag}>`;
        });

        return value;
    }
}

@Pipe({
    name: 'removeHTML',
    standalone: false
})
export class RemoveHTMLPipe implements PipeTransform {
    static transform: any;
    transform(value: string): string {
        if (value && value.length > 0) {
            if (typeof DOMParser !== 'undefined') {
                const parser = new DOMParser();
                let v = value.replace(/(\r\n|\n|\r)/gm, ' ').replace(/ {2,}/g, ' ');
                v = v.replace(/<br\s*[\/]?>/gi, "\n").replace(/<\/p>/gi, "\n\n");
                const doc = parser.parseFromString(v, 'text/html');
                return (doc.body.textContent || '').trim();
            } else {
                let v = value.replace(/(\r\n|\n|\r)/gm, ' ').replace(/ {2,}/g, ' ');
                return v.replace(/<br\s*[\/]?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/(<([^>]+)>)/gi, "").replace(/&nbsp;/g, ' ').trim();
            }
        } else {
            return '';
        }
    }
}

@Pipe({
    name: 'html2Paragraph',
    standalone: false
})
export class HTML2Paragraph implements PipeTransform {
    static transform: any;
    transform(value: string): any {
        if (value && value.length > 0) {
            var tagsFound = [];

            value.replace(/(<([^>]+)>)/gi, (m, m1, m2) => {
                // write data to result objcect
                tagsFound.push({
                    "tagName": m1,
                    "value": m2
                });

                return m;
            });

            return tagsFound;
        } else {
            return null;
        }
    }
}

@Pipe({
    name: 'seoScore',
    standalone: false
})
export class SEOScorePipe implements PipeTransform {
    transform(data: any): any {
        if (data) {
            let html = Array.isArray(data.done) ? data.done.join(' ') : (typeof data.done === 'string' ? data.done : '');

            let rawMainkey = typeof data.mainkey === 'string' ? data.mainkey : (data.mainkey?.text || data.mainkey?.name || '');
            let mainkey = rawMainkey ? String(rawMainkey).replace(/(<([^>]+)>)/gi, "") : '';

            let rawTitle = typeof data.title === 'string' ? data.title : (data.title?.text || data.title?.name || '');
            let title = rawTitle ? String(rawTitle).replace(/(<([^>]+)>)/gi, "") : '';

            let rawDesc = typeof data.description === 'string' ? data.description : (data.description?.text || data.seo?.description?.text || '');
            let description = rawDesc ? String(rawDesc).replace(/(<([^>]+)>)/gi, "") : '';

            let h1 = html.match(/<h1[^>]*>(.*?)<\/h1>/gi);
            let h2 = html.match(/<h2[^>]*>(.*?)<\/h2>/gi);
            let links = html.match(/<a[^>]*>(.*?)<\/a>/gi);
            let img = html.match(/<img [^>]*src="[^"]*"[^>]*>/gm);
            let word_count = [];

            word_count = title ? title.split(/\s+/) : [];
            let total_title = word_count ? word_count.length : 0;
            let title_characters = word_count.join(" ").length;
            let find_title_mainkey = mainkey ? title.toLowerCase().indexOf(mainkey.toLowerCase()) : -1;

            word_count = description ? description.split(/\s+/) : [];
            let total_description = word_count ? word_count.length : 0;
            let description_characters = word_count.join(" ").length;
            let find_description_mainkey = mainkey ? description.toLowerCase().indexOf(mainkey.toLowerCase()) : -1;

            let total_h1 = h1 ? h1.length : 0;
            let h1_words = (h1) ? h1[0].replace(/(<([^>]+)>)/gi, "").split(/\s+/).length : 0;
            let h1_characters = (h1) ? h1[0].replace(/(<([^>]+)>)/gi, "").length : 0;
            let find_h1_mainkey = (h1 && mainkey) ? h1[0].replace(/(<([^>]+)>)/gi, "").toLowerCase().indexOf(mainkey.toLowerCase()) : -1;

            let total_h2 = h2 ? h2.length : 0;

            let doneArr = Array.isArray(data.done) ? data.done : (data.done ? [String(data.done)] : []);
            let first_paragraph = doneArr[0] || '';
            let text = html.replace(/(<([^>]+)>)/gi, "");
            let total_words = text ? text.split(/\s+/).length : 0;
            let find_words_mainkey_in_first_paragraph = (first_paragraph && mainkey) ? String(first_paragraph).replace(/(<([^>]+)>)/gi, "").toLowerCase().indexOf(mainkey.toLowerCase()) : -1;
            let find_words_mainkey = 0;
            if (mainkey) {
                doneArr.forEach((i: any) => {
                    let str = typeof i === 'string' ? i : (i ? String(i) : '');
                    var re = new RegExp(mainkey.toLowerCase(), 'gi');
                    let cleanStr = str.replace(/(<([^>]+)>)/gi, "").toLowerCase();
                    let result = cleanStr.match(re);
                    if (cleanStr.indexOf(mainkey.toLowerCase()) >= 0 && result) {
                        find_words_mainkey = find_words_mainkey + result.length;
                    }
                });
            }
            let mainkey_percent_in_words = (total_words > 0 && mainkey) ? ((find_words_mainkey * (mainkey.split(/\s+/).length)) / total_words) * 100 : 0;

            let total_links = links ? links.length : 0;

            let total_img = img ? img.length : 0;
            let find_mainkey_in_alt = -1;

            return {
                mainkey: mainkey,
                title: {
                    words: total_title,
                    characters: title_characters,
                    findmainkey: find_title_mainkey
                },
                description: {
                    text: description,
                    words: total_description,
                    characters: description_characters,
                    findmainkey: find_description_mainkey
                },
                heading: {
                    h1: {
                        total: total_h1,
                        words: h1_words,
                        characters: h1_characters,
                        findmainkey: find_h1_mainkey
                    },
                    h2: total_h2
                },
                words: {
                    total: total_words,
                    find_mainkey_in_first_paragraph: find_words_mainkey_in_first_paragraph,
                    find_mainkey_in_words: find_words_mainkey,
                    mainkey_percent_in_words: mainkey_percent_in_words
                },
                links: total_links,
                images: {
                    total: total_img,
                    find_mainkey_in_alt: find_mainkey_in_alt
                }
            };
        } else {
            return {
                mainkey: '',
                title: {
                    words: 0,
                    characters: 0,
                    findmainkey: -1
                },
                description: {
                    text: '',
                    words: 0,
                    characters: 0,
                    findmainkey: -1
                },
                heading: {
                    h1: {
                        total: 0,
                        words: 0,
                        characters: 0,
                        findmainkey: -1
                    },
                    h2: 0
                },
                words: {
                    total: 0,
                    find_mainkey_in_first_paragraph: -1,
                    find_mainkey_in_words: -1,
                    mainkey_percent_in_words: 0
                },
                links: 0,
                images: {
                    total: 0,
                    find_mainkey_in_alt: -1
                }
            };
        }
    }
}

@Pipe({
    name: 'slugify',
    standalone: false
})
export class SlugifyPipe implements PipeTransform {
    transform(str: string): string {
        // Chuyển hết sang chữ thường
        str = str.toLowerCase();
        // xóa dấu
        str = str
            .normalize('NFD') // chuyển chuỗi sang unicode tổ hợp
            .replace(/[\u0300-\u036f]/g, ''); // xóa các ký tự dấu sau khi tách tổ hợp
        // Thay ký tự đĐ
        str = str.replace(/[đĐ]/g, 'd');
        // Xóa ký tự đặc biệt
        str = str.replace(/([^0-9a-z-\s])/g, '');
        // Xóa khoảng trắng thay bằng ký tự -
        str = str.replace(/(\s+)/g, '-');
        // Xóa ký tự - liên tiếp
        str = str.replace(/-+/g, '-');
        // xóa phần dư - ở đầu & cuối
        str = str.replace(/^-+|-+$/g, '');

        // return
        return str;
    }
}

@Pipe({
    name: 'renderTrustHTML',
    standalone: false
})
export class renderTrustHTML implements PipeTransform {
    constructor(
        private sanitized: DomSanitizer,
    ) { }
    transform(value: string) {
        if (value && value.length > 0) { 
            value = value
                .replace(/&#92;n/g, '')
                .replace(/&bsol;n/g, '')
                .replace(/\\\\n/g, '')
                .replace(/\\n/g, '')
                .replace(/\\\\r/g, '')
                .replace(/\\r/g, '')
                .replace(/(\r\n|\n|\r)/gm, '')
                .replace(/&nbsp;/g, ' ');

            if (value.indexOf('youtube-playlist') >= 0) {
                // Nếu thẻ iframe đã có sẵn src embed video hợp lệ thì giữ nguyên, không ghi đè thành playlist rỗng
                const hasValidEmbedSrc = /src=["']https?:\/\/www\.youtube\.com\/embed\/[a-zA-Z0-9_-]+/i.test(value);
                if (!hasValidEmbedSrc) {
                    const playlist = $(value).text();
                    value = `<iframe class="youtube-playlist" src="https://www.youtube.com/embed/?playlist=${playlist}&autoplay=0&controls=0&enablejsapi=1&showinfo=0&modestbranding=0&loop=0&fs=1&cc_load_policty=0&iv_load_policy=3&playsinline=1&color=1&widgetid=1"></iframe>`;
                }
            }
            
            return this.sanitized.bypassSecurityTrustHtml(value);
        } else {
            return null;
        }
    }
}

@Pipe({
    name: 'youtube',
    standalone: false
})
export class YoutubePlay implements PipeTransform {
    constructor(
        private sanitized: DomSanitizer,
    ) { }
    transform(code: string) {
        if (code) {
            return this.sanitized.bypassSecurityTrustHtml(`<iframe class="youtube-playlist rounded-lg" src="https://www.youtube.com/embed/${code}" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`);
        } else {
            return 'Không hiển thị được nội dung';
        }
    }
}

@Pipe({
    name: 'shortDomain',
    standalone: false
})
export class ShortDomainPipe implements PipeTransform {
    transform(url: string, args?: any): any {
        if (url) {
            if (url.length > 3) {
                let result: string;
                let match: string[];
                if (match = url.match(/^(?:https?:\/\/)?(?:www\.)?([^:\/\n?=]+)/im)) {
                    result = match[1];
                    if (match = result.match(/^[^.]+\.(.+\..+)$/))
                        result = match[1];
                }
                return result;
            }
            return url;
        }
        return url;
    }
}
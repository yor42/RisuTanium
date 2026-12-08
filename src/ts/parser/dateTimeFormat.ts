const tokenPattern = /YYYY|YY|MMMM|MMM|MM|DDDD|DD|dddd|ddd|HH|hh|mm|ss|X|x|A/g

/**
 * One pass over the format string: a token's output is never scanned again, so month and weekday
 * names (April, August) cannot be rewritten by a later token such as `A`. `time` is in milliseconds;
 * 0 means the current moment.
 */
export const dateTimeFormat = (main:string, time = 0) => {
    const date = time === 0 ? (new Date()) : (new Date(time))
    if(!main){
        return ''
    }
    if(main.startsWith(':')){
        main = main.substring(1)
    }
    if(main.length > 300){
        return ''
    }
    return main.replace(tokenPattern, (token) => {
        switch(token){
            case 'YYYY': return date.getFullYear().toString()
            case 'YY': return date.getFullYear().toString().substring(2)
            case 'MMMM': return Intl.DateTimeFormat('en', { month: 'long' }).format(date)
            case 'MMM': return Intl.DateTimeFormat('en', { month: 'short' }).format(date)
            case 'MM': return (date.getMonth() + 1).toString().padStart(2, '0')
            case 'DDDD': return Math.floor((date.getTime() - new Date(date.getFullYear(), 0, 0).getTime()) / (1000 * 60 * 60 * 24)).toString()
            case 'DD': return date.getDate().toString().padStart(2, '0')
            case 'dddd': return Intl.DateTimeFormat('en', { weekday: 'long' }).format(date)
            case 'ddd': return Intl.DateTimeFormat('en', { weekday: 'short' }).format(date)
            case 'HH': return date.getHours().toString().padStart(2, '0')
            case 'hh': return (date.getHours() % 12 || 12).toString().padStart(2, '0')
            case 'mm': return date.getMinutes().toString().padStart(2, '0')
            case 'ss': return date.getSeconds().toString().padStart(2, '0')
            case 'X': return Math.floor(date.getTime() / 1000).toString()
            case 'x': return date.getTime().toString()
            default: return date.getHours() >= 12 ? 'PM' : 'AM'
        }
    })
}
